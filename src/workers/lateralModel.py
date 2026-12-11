"""
Rectangular-box building model, tributary load integration, and workflow orchestration
for Lateral-Viz. Composes pure, geometry-agnostic building code primitives from aeclib.
"""

from __future__ import annotations

import json
import math
from typing import Any, Dict, List, Sequence, Tuple

from aeclib.us.structural import AsceEdition, resolve_asce_edition
from aeclib.us.structural.load_combinations import get_load_combinations
from aeclib.us.structural.seismic import (
    LFRS_PARAMETERS,
    LfrsType,
    calc_approx_period,
    calc_cs,
    calc_design_spectrum,
    calc_seismic_base_shear,
    calc_seismic_vertical_distribution,
    calc_vertical_exponent_k,
    get_seismic_design_category,
    get_seismic_importance_factor,
)
from aeclib.us.structural.wind import (
    DEFAULT_GUST_EFFECT_FACTOR,
    ENVELOPE_MIN_ROOF_PRESSURE_PSF,
    ENVELOPE_MIN_WALL_PRESSURE_PSF,
    WindProcedure,
    build_wind_criteria,
    calc_directional_wind_pressure,
    calc_end_zone_width_a,
    calc_envelope_wind_pressure,
    calc_ke,
    calc_mean_roof_height,
    calc_parapet_wind_pressures,
    calc_qz,
    get_envelope_gcpf,
    get_roof_cp,
    get_wall_cp,
    validate_envelope_eligibility,
)


def _extract_load_factors(basis: str) -> Tuple[float, float]:
    method = "ASD" if basis.lower() == "asd" else "LRFD"
    w_combos = get_load_combinations(dead={"W": 0.0}, wind={"W": 1.0}, method=method)
    s_combos = get_load_combinations(dead={"E": 0.0}, seismic={"E": 1.0}, method=method)
    w_factor = max((float(c["values"].get("W", 0.0)) for c in w_combos.values()), default=1.0)
    s_factor = max((float(c["values"].get("E", 0.0)) for c in s_combos.values()), default=1.0)
    return round(w_factor, 4), round(s_factor, 4)


def _compute_box_roof_geometry(
    eave_h: float,
    roof_type: str,
    roof_pitch_deg: float,
    length_parallel: float,
    width_perp: float,
    wind_normal_to_ridge: bool,
) -> Tuple[Dict[str, Any], float]:
    pitch = 0.0 if roof_type == "flat" else float(roof_pitch_deg)
    slope_run = 0.0 if roof_type == "flat" else (
        (length_parallel if wind_normal_to_ridge else width_perp)
        if roof_type == "monoslope"
        else 0.5 * (length_parallel if wind_normal_to_ridge else width_perp)
    )
    roof_rise = 0.0 if roof_type == "flat" or pitch == 0.0 else slope_run * math.tan(math.radians(pitch))
    mean_h_res = calc_mean_roof_height(eave_height_ft=eave_h, roof_pitch_deg=pitch, roof_rise_ft=roof_rise)
    return {
        "roof_type": roof_type,
        **mean_h_res,
    }, slope_run


def _integrate_windward_wall_pressure_plf(
    z_low: float,
    z_high: float,
    basic_wind_speed_mph: float,
    exposure_category: str,
    k_d: float,
    k_zt: float,
    k_e: float,
    gust_factor: float,
    windward_cp: float,
    edition: AsceEdition,
    steps: int = 8,
) -> float:
    """Trapezoidally integrate windward external wall pressure q_z * G * C_p over [z_low, z_high] (plf)."""
    if z_high <= z_low:
        return 0.0
    dz = (z_high - z_low) / steps
    total_plf = 0.0
    for i in range(steps):
        z_a = z_low + i * dz
        z_b = z_a + dz
        q_a = calc_qz(basic_wind_speed_mph, z_a, exposure_category, k_d, k_zt, k_e, edition)["q_z_psf"]
        q_b = calc_qz(basic_wind_speed_mph, z_b, exposure_category, k_d, k_zt, k_e, edition)["q_z_psf"]
        total_plf += 0.5 * (q_a + q_b) * gust_factor * windward_cp * dz
    return total_plf


def _gable_triangle_zone_areas(
    width_b: float,
    roof_rise: float,
    end_zone_width: float,
) -> Tuple[float, float]:
    """Split a symmetric gable end-wall triangle area into [0, end_zone_width] and [end_zone_width, width_b]."""
    if roof_rise <= 0 or width_b <= 0:
        return 0.0, 0.0
    total_area = 0.5 * width_b * roof_rise
    w = max(0.0, min(end_zone_width, width_b))
    half_b = 0.5 * width_b
    if w <= half_b:
        area_end = (roof_rise * (w ** 2)) / width_b
    else:
        rem = width_b - w
        area_end = total_area - (roof_rise * (rem ** 2)) / width_b
    return area_end, max(0.0, total_area - area_end)


def _eval_directional_wind(
    story_heights: Sequence[float],
    length_parallel: float,
    width_perp: float,
    roof_type: str,
    roof_geom: Dict[str, Any],
    slope_run: float,
    parapet_h: float,
    criteria: Dict[str, Any],
    ed: AsceEdition,
    w_factor: float,
    wind_normal_to_ridge: bool,
) -> Dict[str, Any]:
    eave_h = float(roof_geom["eave_height_ft"])
    roof_rise = float(roof_geom["roof_rise_ft"])
    mean_h = float(roof_geom["mean_roof_height_ft"])
    pitch = float(roof_geom["roof_pitch_deg"])

    v = float(criteria["basic_wind_speed_mph"])
    exp = str(criteria["exposure_category"])
    k_d, k_e, k_zt = float(criteria["k_d"]), float(criteria["k_e"]), float(criteria["k_zt"])
    g = DEFAULT_GUST_EFFECT_FACTOR

    qh_res = calc_qz(v, mean_h, exp, k_d=k_d, k_zt=k_zt, k_e=k_e, edition=ed)
    q_h = float(qh_res["q_z_psf"])

    wall_cp = get_wall_cp(length_parallel, width_perp)
    roof_cp = get_roof_cp(
        mean_roof_height_ft=mean_h,
        length_parallel_ft=length_parallel,
        roof_pitch_deg=pitch,
        wind_normal_to_ridge=wind_normal_to_ridge,
    )
    gc_pi_pos = float(criteria["gc_pi_pos"])
    gc_pi_neg = float(criteria["gc_pi_neg"])

    leeward_p = calc_directional_wind_pressure(q_h, wall_cp["leeward"], g, q_h, gc_pi_pos, gc_pi_neg)
    side_p = calc_directional_wind_pressure(q_h, wall_cp["side"], g, q_h, gc_pi_pos, gc_pi_neg)
    roof_ww_neg_p = calc_directional_wind_pressure(q_h, roof_cp["windward_neg"], g, q_h, gc_pi_pos, gc_pi_neg)
    roof_ww_pos_p = calc_directional_wind_pressure(q_h, roof_cp["windward_pos"], g, q_h, gc_pi_pos, gc_pi_neg)
    roof_lw_p = calc_directional_wind_pressure(q_h, roof_cp["leeward"], g, q_h, gc_pi_pos, gc_pi_neg)

    # Parapet horizontal thrust on rectangular box top edge
    parapet_net_psf = 0.0
    parapet_plf = 0.0
    if parapet_h > 0:
        qp_psf = calc_qz(v, eave_h + parapet_h, exp, k_d=k_d, k_zt=k_zt, k_e=k_e, edition=ed)["q_z_psf"]
        parapet_p = calc_parapet_wind_pressures(qp_psf)
        parapet_net_psf = float(parapet_p["net_lateral_psf"]) * w_factor
        parapet_plf = parapet_net_psf * parapet_h

    # Projected horizontal roof thrust on sloped roof geometry (wind normal to ridge)
    roof_horiz_plf = 0.0
    if roof_rise > 0 and roof_cp["mode"] == "normal_to_ridge":
        case_pos_psf = (roof_ww_pos_p["external_psf"] - roof_lw_p["external_psf"]) * w_factor
        case_neg_psf = (roof_ww_neg_p["external_psf"] - roof_lw_p["external_psf"]) * w_factor
        gov_roof_psf = max(0.0, case_pos_psf, case_neg_psf)
        hip_ratio = max(0.5, 1.0 - (0.5 * slope_run / max(width_perp, 1.0))) if roof_type == "hip" else 1.0
        roof_horiz_plf = gov_roof_psf * roof_rise * hip_ratio

    # Cumulative elevations & tributary wall strip integration
    elevations: List[float] = []
    z_run = 0.0
    for sh in story_heights:
        z_run += sh
        elevations.append(z_run)

    ww_cp = float(wall_cp["windward"])
    leeward_ext_psf = float(leeward_p["external_psf"]) * w_factor
    leeward_lateral_psf = abs(leeward_ext_psf)

    z_grade_top = 0.5 * story_heights[0]
    grade_ww_plf = _integrate_windward_wall_pressure_plf(
        0.0, z_grade_top, v, exp, k_d, k_zt, k_e, g, ww_cp, ed
    ) * w_factor
    grade_lw_plf = leeward_lateral_psf * z_grade_top
    grade_total_plf = grade_ww_plf + grade_lw_plf
    grade_force_kips = (grade_total_plf * width_perp) / 1000.0

    n_stories = len(story_heights)
    levels: List[Dict[str, Any]] = []
    for idx in range(n_stories):
        lvl_num = idx + 1
        z_lvl = elevations[idx]
        z_bot = z_lvl - 0.5 * story_heights[idx]
        z_top = eave_h if idx == n_stories - 1 else z_lvl + 0.5 * story_heights[idx + 1]

        ww_plf = _integrate_windward_wall_pressure_plf(
            z_bot, z_top, v, exp, k_d, k_zt, k_e, g, ww_cp, ed
        ) * w_factor
        lw_plf = leeward_lateral_psf * (z_top - z_bot)
        extra_plf = (roof_horiz_plf + parapet_plf) if idx == n_stories - 1 else 0.0

        factored_plf = ww_plf + lw_plf + extra_plf
        force_kips = (factored_plf * width_perp) / 1000.0

        qz_lvl = calc_qz(v, z_lvl, exp, k_d=k_d, k_zt=k_zt, k_e=k_e, edition=ed)
        ww_psf_at_lvl = qz_lvl["q_z_psf"] * g * ww_cp * w_factor

        levels.append(
            {
                "level": lvl_num,
                "label": "Roof" if idx == n_stories - 1 else f"Level {lvl_num}",
                "elevation_ft": round(z_lvl, 4),
                "tributary_bottom_ft": round(z_bot, 4),
                "tributary_top_ft": round(z_top, 4),
                "k_z": qz_lvl["k_z"],
                "q_z_psf": round(qz_lvl["q_z_psf"], 4),
                "windward_psf": round(ww_psf_at_lvl, 4),
                "leeward_psf": round(leeward_ext_psf, 4),
                "line_load_plf": round(factored_plf, 2),
                "force_kips": round(force_kips, 4),
            }
        )

    base_shear_kips = round(sum(item["force_kips"] for item in levels), 4)
    base_shear_plf = round((base_shear_kips * 1000.0) / width_perp, 2)

    # Vertical pressure profile samples for Elevation SVG
    sample_zs = sorted({0.0, min(15.0, eave_h), *elevations})
    pressure_profile: List[Dict[str, Any]] = []
    for z_sample in sample_zs:
        qz_s = calc_qz(v, z_sample, exp, k_d=k_d, k_zt=k_zt, k_e=k_e, edition=ed)
        ww_psf = qz_s["q_z_psf"] * g * ww_cp * w_factor
        pressure_profile.append(
            {
                "z_ft": round(z_sample, 4),
                "k_z": qz_s["k_z"],
                "q_z_psf": round(qz_s["q_z_psf"], 4),
                "windward_psf": round(ww_psf, 2),
                "leeward_psf": round(leeward_ext_psf, 2),
                "net_lateral_psf": round(ww_psf + leeward_lateral_psf, 2),
            }
        )

    surface_pressures = {
        "windward_at_eave_psf": round(pressure_profile[-1]["windward_psf"], 2),
        "leeward_psf": round(leeward_ext_psf, 2),
        "side_psf": round(side_p["external_psf"] * w_factor, 2),
        "roof_windward_neg_psf": round(roof_ww_neg_p["external_psf"] * w_factor, 2),
        "roof_windward_pos_psf": round(roof_ww_pos_p["external_psf"] * w_factor, 2),
        "roof_leeward_psf": round(roof_lw_p["external_psf"] * w_factor, 2),
        "parapet_net_psf": round(parapet_net_psf, 2),
        "internal_pos_psf": round(leeward_p["internal_pos_psf"] * w_factor, 2),
        "internal_neg_psf": round(leeward_p["internal_neg_psf"] * w_factor, 2),
    }

    advisories: List[Dict[str, str]] = []
    if mean_h > 100.0:
        advisories.append(
            {
                "code": "height_over_100ft",
                "severity": "warning",
                "message": "Mean roof height exceeds the 100 ft low/mid-rise visualization scope.",
            }
        )
    elif mean_h > 60.0:
        advisories.append(
            {
                "code": "height_over_60ft",
                "severity": "info",
                "message": "Mean roof height exceeds the 60 ft low-rise threshold; all-heights directional procedure applies.",
            }
        )
    if mean_h / min(length_parallel, width_perp) > 4.0:
        advisories.append(
            {
                "code": "slender_aspect_ratio",
                "severity": "warning",
                "message": (
                    "Building aspect ratio exceeds 4:1; verify rigid-building fundamental frequency "
                    "before using default gust factor."
                ),
            }
        )
    if ed == AsceEdition.ASCE_7_22 and criteria["risk_category"] in ("III", "IV"):
        advisories.append(
            {
                "code": "tornado_load_check",
                "severity": "info",
                "message": (
                    "Risk Category III and IV structures may also require tornado load evaluation "
                    "in tornado-prone regions."
                ),
            }
        )

    return {
        "procedure": WindProcedure.DIRECTIONAL.value,
        "edition": ed.value,
        "load_factor": w_factor,
        "criteria": criteria,
        "geometry": {
            **roof_geom,
            "length_parallel_ft": round(length_parallel, 4),
            "width_perpendicular_ft": round(width_perp, 4),
            "parapet_height_ft": round(parapet_h, 4),
            "story_count": n_stories,
        },
        "k_h": qh_res["k_z"],
        "q_h_psf": round(q_h, 4),
        "gust_factor": g,
        "wall_cp": wall_cp,
        "roof_cp": roof_cp,
        "surface_pressures": surface_pressures,
        "pressure_profile": pressure_profile,
        "ground_tributary": {
            "z_top_ft": round(z_grade_top, 4),
            "line_load_plf": round(grade_total_plf, 2),
            "force_kips": round(grade_force_kips, 4),
        },
        "levels": levels,
        "base_shear_kips": base_shear_kips,
        "base_shear_plf": base_shear_plf,
        "advisories": advisories,
    }


def _eval_envelope_wind(
    story_heights: Sequence[float],
    length_parallel: float,
    width_perp: float,
    roof_type: str,
    roof_geom: Dict[str, Any],
    slope_run: float,
    parapet_h: float,
    criteria: Dict[str, Any],
    ed: AsceEdition,
    w_factor: float,
    wind_normal_to_ridge: bool,
    is_moment_resisting_frame: bool,
    eligibility: Dict[str, Any],
) -> Dict[str, Any]:
    eave_h = float(roof_geom["eave_height_ft"])
    roof_rise = float(roof_geom["roof_rise_ft"])
    mean_h = float(roof_geom["mean_roof_height_ft"])
    pitch = float(roof_geom["roof_pitch_deg"])

    v = float(criteria["basic_wind_speed_mph"])
    exp = str(criteria["exposure_category"])
    k_d, k_e, k_zt = float(criteria["k_d"]), float(criteria["k_e"]), float(criteria["k_zt"])
    load_case = "A" if wind_normal_to_ridge else "B"

    qh_res = calc_qz(
        v, mean_h, exp, k_d=k_d, k_zt=k_zt, k_e=k_e, edition=ed, procedure=WindProcedure.ENVELOPE
    )
    q_h = float(qh_res["q_z_psf"])

    least_dim = min(length_parallel, width_perp)
    edge_a = calc_end_zone_width_a(least_horizontal_dim_ft=least_dim, mean_roof_height_ft=mean_h)
    end_w = min(float(edge_a["two_a_ft"]), width_perp)
    int_w = max(0.0, width_perp - end_w)

    gcpf_res = get_envelope_gcpf(roof_pitch_deg=pitch, load_case=load_case)
    gcpf = gcpf_res["zones"]
    gc_pi_pos = float(criteria["gc_pi_pos"])
    gc_pi_neg = float(criteria["gc_pi_neg"])

    zone_pressures: Dict[str, Dict[str, float]] = {}
    for zone_name, coeff in gcpf.items():
        zp = calc_envelope_wind_pressure(q_h, coeff, gc_pi_pos=gc_pi_pos, gc_pi_neg=gc_pi_neg)
        zone_pressures[zone_name] = {
            "gc_pf": coeff,
            "external_psf": round(zp["external_psf"] * w_factor, 2),
            "with_pos_gcpi_psf": round(zp["with_pos_gcpi_psf"] * w_factor, 2),
            "with_neg_gcpi_psf": round(zp["with_neg_gcpi_psf"] * w_factor, 2),
        }

    if load_case == "A":
        ww_int, lw_int, ww_end, lw_end = "1", "4", "1E", "4E"
    else:
        ww_int, lw_int, ww_end, lw_end = "5", "6", "5E", "6E"

    wall_net_int_psf = q_h * (gcpf[ww_int] - gcpf[lw_int]) * w_factor
    wall_net_end_psf = q_h * (gcpf[ww_end] - gcpf[lw_end]) * w_factor

    parapet_net_psf = 0.0
    parapet_plf = 0.0
    if parapet_h > 0:
        qp_psf = calc_qz(
            v, eave_h + parapet_h, exp, k_d=k_d, k_zt=k_zt, k_e=k_e, edition=ed, procedure=WindProcedure.ENVELOPE
        )["q_z_psf"]
        parapet_p = calc_parapet_wind_pressures(qp_psf)
        parapet_net_psf = float(parapet_p["net_lateral_psf"]) * w_factor
        parapet_plf = parapet_net_psf * parapet_h

    # Sloped roof / gable end-wall triangle horizontal thrust on the rectangular box
    roof_end_plf = 0.0
    roof_int_plf = 0.0
    roof_proj_area = 0.0
    if roof_rise > 0 and roof_type != "flat":
        if load_case == "A":
            raw_end_psf = q_h * (gcpf["2E"] - gcpf["3E"]) * w_factor
            raw_int_psf = q_h * (gcpf["2"] - gcpf["3"]) * w_factor
            hip_ratio = max(0.5, 1.0 - (0.5 * slope_run / max(width_perp, 1.0))) if roof_type == "hip" else 1.0
            eff_end_psf = raw_end_psf if is_moment_resisting_frame else max(0.0, raw_end_psf)
            eff_int_psf = raw_int_psf if is_moment_resisting_frame else max(0.0, raw_int_psf)
            roof_end_plf = eff_end_psf * roof_rise * hip_ratio
            roof_int_plf = eff_int_psf * roof_rise * hip_ratio
            roof_proj_area = width_perp * roof_rise * hip_ratio
        else:
            area_end, area_int = _gable_triangle_zone_areas(width_perp, roof_rise, end_w)
            roof_proj_area = area_end + area_int
            if roof_type in ("gable", "monoslope"):
                wall_end_psf = q_h * (gcpf["5E"] - gcpf["6E"]) * w_factor
                wall_int_psf = q_h * (gcpf["5"] - gcpf["6"]) * w_factor
                roof_end_plf = (wall_end_psf * area_end) / end_w if end_w > 0 else 0.0
                roof_int_plf = (wall_int_psf * area_int) / int_w if int_w > 0 else 0.0
            elif roof_type == "hip":
                raw_end_psf = q_h * (gcpf["2E"] - gcpf["3E"]) * w_factor
                raw_int_psf = q_h * (gcpf["2"] - gcpf["3"]) * w_factor
                eff_end_psf = raw_end_psf if is_moment_resisting_frame else max(0.0, raw_end_psf)
                eff_int_psf = raw_int_psf if is_moment_resisting_frame else max(0.0, raw_int_psf)
                roof_end_plf = (eff_end_psf * area_end) / end_w if end_w > 0 else 0.0
                roof_int_plf = (eff_int_psf * area_int) / int_w if int_w > 0 else 0.0

    # Distribute Envelope pressures and minimum wind loads (16 psf wall / 8 psf roof) across levels
    elevations: List[float] = []
    z_run = 0.0
    for sh in story_heights:
        z_run += sh
        elevations.append(z_run)

    n_stories = len(story_heights)

    calc_levels: List[Dict[str, Any]] = []
    min_levels: List[Dict[str, Any]] = []
    for idx in range(n_stories):
        z_lvl = elevations[idx]
        z_bot = z_lvl - 0.5 * story_heights[idx]
        z_top = eave_h if idx == n_stories - 1 else z_lvl + 0.5 * story_heights[idx + 1]
        trib_h = z_top - z_bot
        is_roof = idx == n_stories - 1
        label = "Roof" if is_roof else f"Level {idx + 1}"

        end_plf = wall_net_end_psf * trib_h + ((roof_end_plf + parapet_plf) if is_roof else 0.0)
        int_plf = wall_net_int_psf * trib_h + ((roof_int_plf + parapet_plf) if is_roof else 0.0)
        force_kips = (end_plf * end_w + int_plf * int_w) / 1000.0
        avg_plf = (force_kips * 1000.0) / width_perp
        calc_levels.append(
            {
                "level": idx + 1,
                "label": label,
                "elevation_ft": round(z_lvl, 4),
                "tributary_bottom_ft": round(z_bot, 4),
                "tributary_top_ft": round(z_top, 4),
                "k_h": qh_res["k_z"],
                "q_h_psf": round(q_h, 4),
                "end_zone_line_load_plf": round(end_plf, 2),
                "interior_zone_line_load_plf": round(int_plf, 2),
                "line_load_plf": round(avg_plf, 2),
                "force_kips": round(force_kips, 4),
            }
        )

        wall_lbs = ENVELOPE_MIN_WALL_PRESSURE_PSF * trib_h * width_perp
        extra_lbs = (
            (ENVELOPE_MIN_ROOF_PRESSURE_PSF * roof_proj_area)
            + (ENVELOPE_MIN_WALL_PRESSURE_PSF * parapet_h * width_perp)
            if is_roof
            else 0.0
        )
        min_force_kips = ((wall_lbs + extra_lbs) * w_factor) / 1000.0
        min_plf = (min_force_kips * 1000.0) / width_perp
        min_levels.append(
            {
                "level": idx + 1,
                "label": label,
                "elevation_ft": round(z_lvl, 4),
                "tributary_bottom_ft": round(z_bot, 4),
                "tributary_top_ft": round(z_top, 4),
                "k_h": qh_res["k_z"],
                "q_h_psf": round(q_h, 4),
                "end_zone_line_load_plf": round(min_plf, 2),
                "interior_zone_line_load_plf": round(min_plf, 2),
                "line_load_plf": round(min_plf, 2),
                "force_kips": round(min_force_kips, 4),
            }
        )

    calc_base_shear = round(sum(item["force_kips"] for item in calc_levels), 4)
    min_base_shear = round(sum(item["force_kips"] for item in min_levels), 4)
    minimum_load_governs = min_base_shear > calc_base_shear
    gov_levels = min_levels if minimum_load_governs else calc_levels
    gov_base_shear = min_base_shear if minimum_load_governs else calc_base_shear
    gov_base_shear_plf = round((gov_base_shear * 1000.0) / width_perp, 2)

    z_grade_top = 0.5 * story_heights[0]
    if minimum_load_governs:
        g_plf = ENVELOPE_MIN_WALL_PRESSURE_PSF * z_grade_top * w_factor
        ground_trib = {
            "z_top_ft": round(z_grade_top, 4),
            "end_zone_line_load_plf": round(g_plf, 2),
            "interior_zone_line_load_plf": round(g_plf, 2),
            "line_load_plf": round(g_plf, 2),
            "force_kips": round((g_plf * width_perp) / 1000.0, 4),
        }
    else:
        g_end_plf = wall_net_end_psf * z_grade_top
        g_int_plf = wall_net_int_psf * z_grade_top
        g_force = (g_end_plf * end_w + g_int_plf * int_w) / 1000.0
        ground_trib = {
            "z_top_ft": round(z_grade_top, 4),
            "end_zone_line_load_plf": round(g_end_plf, 2),
            "interior_zone_line_load_plf": round(g_int_plf, 2),
            "line_load_plf": round((g_force * 1000.0) / width_perp, 2),
            "force_kips": round(g_force, 4),
        }

    surface_pressures = {
        "windward_end_zone_psf": zone_pressures[ww_end]["external_psf"],
        "windward_interior_zone_psf": zone_pressures[ww_int]["external_psf"],
        "leeward_end_zone_psf": zone_pressures[lw_end]["external_psf"],
        "leeward_interior_zone_psf": zone_pressures[lw_int]["external_psf"],
        "roof_windward_end_zone_psf": zone_pressures["2E"]["external_psf"],
        "roof_windward_interior_zone_psf": zone_pressures["2"]["external_psf"],
        "roof_leeward_end_zone_psf": zone_pressures["3E"]["external_psf"],
        "roof_leeward_interior_zone_psf": zone_pressures["3"]["external_psf"],
        "parapet_net_psf": round(parapet_net_psf, 2),
        "internal_pos_psf": round(q_h * gc_pi_pos * w_factor, 2),
        "internal_neg_psf": round(q_h * gc_pi_neg * w_factor, 2),
    }

    pressure_profile = [
        {
            "z_ft": round(z_s, 4),
            "k_h": qh_res["k_z"],
            "q_h_psf": round(q_h, 4),
            "end_zone_net_lateral_psf": round(wall_net_end_psf, 2),
            "interior_zone_net_lateral_psf": round(wall_net_int_psf, 2),
        }
        for z_s in sorted({0.0, *(lvl["elevation_ft"] for lvl in gov_levels)})
    ]

    advisories: List[Dict[str, str]] = list(eligibility.get("advisories", []))
    if roof_type in ("hip", "monoslope"):
        advisories.append(
            {
                "code": "non_gable_roof_envelope",
                "severity": "info",
                "message": (
                    f"Envelope pressure coefficients are tabulated for flat and gable roofs; "
                    f"verify applicability for {roof_type} roof geometry or cross-check with the directional procedure."
                ),
            }
        )
    if minimum_load_governs:
        advisories.append(
            {
                "code": "minimum_wind_load_governs",
                "severity": "info",
                "message": "Minimum design wind load governs over the calculated envelope wind forces.",
            }
        )
    if ed == AsceEdition.ASCE_7_22 and criteria["risk_category"] in ("III", "IV"):
        advisories.append(
            {
                "code": "tornado_load_check",
                "severity": "info",
                "message": (
                    "Risk Category III and IV structures may also require tornado load evaluation "
                    "in tornado-prone regions."
                ),
            }
        )

    return {
        "procedure": WindProcedure.ENVELOPE.value,
        "load_case": load_case,
        "edition": ed.value,
        "load_factor": w_factor,
        "criteria": criteria,
        "eligibility": eligibility,
        "geometry": {
            **roof_geom,
            "length_parallel_ft": round(length_parallel, 4),
            "width_perpendicular_ft": round(width_perp, 4),
            "parapet_height_ft": round(parapet_h, 4),
            "story_count": n_stories,
            **edge_a,
            "end_zone_width_ft": round(end_w, 4),
            "interior_zone_width_ft": round(int_w, 4),
        },
        "k_h": qh_res["k_z"],
        "q_h_psf": round(q_h, 4),
        "gcpf": gcpf_res,
        "zone_pressures": zone_pressures,
        "surface_pressures": surface_pressures,
        "pressure_profile": pressure_profile,
        "ground_tributary": ground_trib,
        "levels": gov_levels,
        "minimum_load_governs": minimum_load_governs,
        "calculated_base_shear_kips": calc_base_shear,
        "minimum_base_shear_kips": min_base_shear,
        "base_shear_kips": gov_base_shear,
        "base_shear_plf": gov_base_shear_plf,
        "advisories": advisories,
    }


def _eval_seismic_elf(
    cfg: Dict[str, Any],
    story_heights: Sequence[float],
    length_parallel: float,
    width_perp: float,
    ed: AsceEdition,
    s_factor: float,
) -> Dict[str, Any]:
    # Rectangular-box dead-load seismic weight takeoff (owned by Lateral-Viz building model)
    plan_area = length_parallel * width_perp
    perimeter = 2.0 * (length_parallel + width_perp)
    dl_floor = float(cfg["dlFloor"])
    dl_floor1 = float(cfg.get("dlFloor1", dl_floor))
    dl_roof = float(cfg["dlRoof"])
    dl_wall = float(cfg["dlWall"])
    n_stories = len(story_heights)

    elevations: List[float] = []
    running_z = 0.0
    for sh in story_heights:
        running_z += sh
        elevations.append(round(running_z, 4))

    story_weights_kips: List[float] = []
    for idx in range(n_stories):
        is_roof = idx == n_stories - 1
        if is_roof:
            slab_psf = dl_roof
        elif idx == 0:
            slab_psf = dl_floor1
        else:
            slab_psf = dl_floor
        trib_wall_h = 0.5 * story_heights[idx] if is_roof else 0.5 * (story_heights[idx] + story_heights[idx + 1])
        w_lbs = plan_area * slab_psf + perimeter * trib_wall_h * dl_wall
        story_weights_kips.append(round(w_lbs / 1000.0, 4))

    total_weight_kips = round(sum(story_weights_kips), 2)
    total_height = elevations[-1]

    # Compose pure aeclib seismic ELF primitives
    direct_mode = str(cfg["smode"]) == "direct"
    spectrum = calc_design_spectrum(
        s_s=float(cfg["Ss"]),
        s_1=float(cfg["S1"]),
        site_class=str(cfg["site"]),
        edition=ed,
        s_ds_override=float(cfg["Sds"]) if direct_mode else None,
        s_d1_override=float(cfg["Sd1"]) if direct_mode else None,
    )
    risk_cat = str(cfg["risk"])
    sdc_res = get_seismic_design_category(
        s_ds=spectrum["s_ds"],
        s_d1=spectrum["s_d1"],
        risk_category=risk_cat,
        s_1=float(cfg["S1"]),
    )
    ie = float(get_seismic_importance_factor(risk_cat)["value"])
    lfrs = LfrsType(str(cfg["lfrs"]))
    r_val = float(cfg["R"]) if cfg.get("R") is not None else LFRS_PARAMETERS[lfrs]["r_default"]

    approx_t_res = calc_approx_period(height_ft=total_height, lfrs_type=lfrs)
    period_override = cfg.get("T")
    period_sec = float(period_override) if period_override is not None else float(approx_t_res["period_sec"])
    k_exp = calc_vertical_exponent_k(period_sec)

    cs_res = calc_cs(
        s_ds=spectrum["s_ds"],
        s_d1=spectrum["s_d1"],
        r_factor=r_val,
        importance_factor=ie,
        period_sec=period_sec,
        t_l_sec=float(cfg["Tl"]),
        s_1=float(cfg["S1"]),
    )
    base_shear_res = calc_seismic_base_shear(
        c_s=cs_res["c_s"],
        total_weight_kips=total_weight_kips,
    )
    unfactored_base_shear_kips = float(base_shear_res["base_shear_kips"])
    factored_base_shear_kips = round(unfactored_base_shear_kips * s_factor, 4)
    dist_res = calc_seismic_vertical_distribution(
        story_weights_kips=story_weights_kips,
        elevations_ft=elevations,
        base_shear_kips=factored_base_shear_kips,
        k_exponent=k_exp,
    )

    # Decorate pure force distribution with Lateral-Viz UI labels & rectangular-width plf
    levels: List[Dict[str, Any]] = []
    for item in dist_res["levels"]:
        lvl_num = int(item["level"])
        force_kips = float(item["force_kips"])
        levels.append(
            {
                **item,
                "label": "Roof" if lvl_num == n_stories else f"Level {lvl_num}",
                "line_load_plf": round((force_kips * 1000.0) / width_perp, 2),
            }
        )

    reconciled_v = float(dist_res["base_shear_kips"])
    base_shear_plf = round((reconciled_v * 1000.0) / width_perp, 2)

    advisories: List[Dict[str, str]] = list(spectrum["advisories"])
    if total_height > 100.0:
        advisories.append(
            {
                "code": "height_over_100ft",
                "severity": "warning",
                "message": "Total building height exceeds the 100 ft low/mid-rise visualization scope.",
            }
        )
    if lfrs == LfrsType.WOOD_SHEAR and sdc_res["sdc"] in ("D", "E", "F") and total_height > 65.0:
        advisories.append(
            {
                "code": "lfrs_height_advisory",
                "severity": "warning",
                "message": (
                    "Light-frame wood shear wall systems have a 65 ft height limit in high seismic design categories."
                ),
            }
        )

    return {
        "edition": ed.value,
        "load_factor": s_factor,
        "risk_category": risk_cat,
        "importance_factor": ie,
        "lfrs_type": lfrs.value,
        "r_factor": r_val,
        "spectrum": spectrum,
        "sdc": sdc_res["sdc"],
        "period_sec": round(period_sec, 4),
        "approx_period_sec": approx_t_res["period_sec"],
        "t_l_sec": float(cfg["Tl"]),
        "k_exponent": k_exp,
        "cs": cs_res,
        "total_weight_kips": total_weight_kips,
        "unfactored_base_shear_kips": unfactored_base_shear_kips,
        "levels": levels,
        "base_shear_kips": reconciled_v,
        "base_shear_plf": base_shear_plf,
        "advisories": advisories,
    }


def eval_lateral_json(payload_json: str) -> str:
    cfg = json.loads(payload_json)
    code_id = str(cfg["code"])
    basis = str(cfg["basis"]).lower()
    ed = resolve_asce_edition(code_id)
    w_factor, s_factor = _extract_load_factors(basis)

    stories = int(cfg["stories"])
    sh = float(cfg["sh"])
    sh1 = float(cfg["sh1"])
    story_heights = [sh1] + [sh] * max(0, stories - 1)
    eave_h = sum(story_heights)

    wdir = int(cfg["wdir"])
    # Ridge runs along X (L): 90/270 deg wind acts along B (normal to ridge); 0/180 deg acts along L (parallel)
    if wdir in (90, 270):
        length_parallel = float(cfg["B"])
        width_perp = float(cfg["L"])
        wind_normal_to_ridge = True
    else:
        length_parallel = float(cfg["L"])
        width_perp = float(cfg["B"])
        wind_normal_to_ridge = False

    roof_type = str(cfg["roof"])
    roof_pitch = float(cfg["pitch"])
    parapet_h = float(cfg["parapet"])
    roof_geom, slope_run = _compute_box_roof_geometry(
        eave_h, roof_type, roof_pitch, length_parallel, width_perp, wind_normal_to_ridge
    )
    mean_h = float(roof_geom["mean_roof_height_ft"])
    least_dim = min(length_parallel, width_perp)

    envelope_eligibility = validate_envelope_eligibility(
        mean_roof_height_ft=mean_h,
        least_horizontal_dim_ft=least_dim,
        enclosure_classification=str(cfg["encl"]),
        edition=ed,
    )
    envelope_eligibility["roof_type"] = roof_type

    ke_res = calc_ke(float(cfg["elev"]), conservative=bool(cfg["consKe"]), edition=ed)
    criteria = build_wind_criteria(
        basic_wind_speed_mph=float(cfg["V"]),
        exposure_category=str(cfg["exp"]),
        risk_category=str(cfg["risk"]),
        enclosure_classification=str(cfg["encl"]),
        elevation_ft=float(cfg["elev"]),
        conservative_ke=True if ed == AsceEdition.ASCE_7_10 else bool(cfg["consKe"]),
        k_zt=float(cfg["Kzt"]),
    )
    criteria["k_e"] = ke_res["value"]

    requested_proc = str(cfg.get("wproc", "directional")).lower()
    if requested_proc not in ("directional", "envelope"):
        requested_proc = "directional"

    fallback_advisories: List[Dict[str, str]] = []
    if requested_proc == "envelope" and envelope_eligibility["eligible"]:
        effective_proc = "envelope"
        wind_res = _eval_envelope_wind(
            story_heights=story_heights,
            length_parallel=length_parallel,
            width_perp=width_perp,
            roof_type=roof_type,
            roof_geom=roof_geom,
            slope_run=slope_run,
            parapet_h=parapet_h,
            criteria=criteria,
            ed=ed,
            w_factor=w_factor,
            wind_normal_to_ridge=wind_normal_to_ridge,
            is_moment_resisting_frame=(str(cfg.get("lfrs")) == "steel_smf"),
            eligibility=envelope_eligibility,
        )
    else:
        effective_proc = "directional"
        if requested_proc == "envelope" and not envelope_eligibility["eligible"]:
            reason_text = " ".join(envelope_eligibility.get("reasons", []))
            fallback_advisories.append(
                {
                    "code": "envelope_fallback_to_directional",
                    "severity": "warning",
                    "message": (
                        f"Envelope Procedure is ineligible for this building ({reason_text}) "
                        "Showing Directional Procedure instead."
                    ),
                }
            )
        wind_res = _eval_directional_wind(
            story_heights=story_heights,
            length_parallel=length_parallel,
            width_perp=width_perp,
            roof_type=roof_type,
            roof_geom=roof_geom,
            slope_run=slope_run,
            parapet_h=parapet_h,
            criteria=criteria,
            ed=ed,
            w_factor=w_factor,
            wind_normal_to_ridge=wind_normal_to_ridge,
        )

    seismic_res = _eval_seismic_elf(
        cfg=cfg,
        story_heights=story_heights,
        length_parallel=length_parallel,
        width_perp=width_perp,
        ed=ed,
        s_factor=s_factor,
    )

    vw = float(wind_res["base_shear_kips"])
    vs = float(seismic_res["base_shear_kips"])
    if abs(vw - vs) < 1e-4:
        governing = "tie"
        gov_val = vw
    elif vw > vs:
        governing = "wind"
        gov_val = vw
    else:
        governing = "seismic"
        gov_val = vs

    seen = set()
    advisories: List[Dict[str, str]] = []
    for item in (
        fallback_advisories
        + list(wind_res.get("advisories", []))
        + list(seismic_res.get("advisories", []))
    ):
        if item["code"] not in seen:
            seen.add(item["code"])
            advisories.append(item)

    return json.dumps(
        {
            "code": code_id,
            "asceEdition": ed.value,
            "basis": basis,
            "requestedWindProcedure": requested_proc,
            "effectiveWindProcedure": effective_proc,
            "envelopeEligibility": envelope_eligibility,
            "windLoadFactor": w_factor,
            "seismicLoadFactor": s_factor,
            "wind": wind_res,
            "seismic": seismic_res,
            "governing": governing,
            "governingBaseShearKips": round(gov_val, 4),
            "advisories": advisories,
        }
    )
