"""
Blender 5.3 procedural 3D model generator for Smart Elam Cinematic Movie Portal.
Inspired by the user's reference images:
- Central glowing energy core & swirling inner chamber + glass portal shell
- Heavy layered metallic circular portal housing with radial armor plates & cylinders
- Three independent orbital torus rings with radial fins/brackets
- Flanking mechanical stabilizer arms with glowing cyan circular joints
- Floating holographic movie poster frames orbiting the portal
Exports:
- d:/movie-portal/3d/models/cinematic-portal.glb
- d:/movie-portal/3d/models/cinematic-portal.blend
- d:/movie-portal/3d/models/preview.png
"""

import math
import os
import bpy
import bmesh
from mathutils import Euler, Vector

OUTPUT_DIR = r"D:\movie-portal\3d\models"
GLB_PATH = os.path.join(OUTPUT_DIR, "cinematic-portal.glb")
BLEND_PATH = os.path.join(OUTPUT_DIR, "cinematic-portal.blend")
PREVIEW_PATH = os.path.join(OUTPUT_DIR, "preview.png")

os.makedirs(OUTPUT_DIR, exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def set_smooth(obj):
    if obj.type != "MESH":
        return
    for poly in obj.data.polygons:
        poly.use_smooth = True


def make_principled_material(
    name,
    base_color=(0.1, 0.12, 0.16, 1.0),
    metallic=0.85,
    roughness=0.28,
    emission_color=None,
    emission_strength=0.0,
    transmission=0.0,
    alpha=1.0,
    ior=1.45,
):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    bsdf = nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = base_color
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    if "IOR" in bsdf.inputs:
        bsdf.inputs["IOR"].default_value = ior
    if "Transmission Weight" in bsdf.inputs:
        bsdf.inputs["Transmission Weight"].default_value = transmission
    elif "Transmission" in bsdf.inputs:
        bsdf.inputs["Transmission"].default_value = transmission
    if "Alpha" in bsdf.inputs:
        bsdf.inputs["Alpha"].default_value = alpha
    if emission_color is not None and emission_strength > 0:
        if "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = emission_color
        elif "Emission" in bsdf.inputs:
            bsdf.inputs["Emission"].default_value = emission_color
        if "Emission Strength" in bsdf.inputs:
            bsdf.inputs["Emission Strength"].default_value = emission_strength

    if alpha < 1.0 or transmission > 0.0:
        if hasattr(mat, "blend_method"):
            mat.blend_method = "BLEND"
    return mat


def create_materials():
    return {
        "dark_titanium": make_principled_material(
            "Mat_DarkTitanium",
            base_color=(0.055, 0.068, 0.092, 1.0),
            metallic=0.92,
            roughness=0.26,
        ),
        "gunmetal": make_principled_material(
            "Mat_Gunmetal",
            base_color=(0.14, 0.16, 0.21, 1.0),
            metallic=0.88,
            roughness=0.34,
        ),
        "chrome_accent": make_principled_material(
            "Mat_ChromeAccent",
            base_color=(0.62, 0.72, 0.85, 1.0),
            metallic=0.98,
            roughness=0.14,
        ),
        "cyan_energy": make_principled_material(
            "Mat_CyanEnergy",
            base_color=(0.0, 0.88, 1.0, 1.0),
            metallic=0.1,
            roughness=0.12,
            emission_color=(0.0, 0.85, 1.0, 1.0),
            emission_strength=6.5,
        ),
        "violet_energy": make_principled_material(
            "Mat_VioletEnergy",
            base_color=(0.55, 0.22, 1.0, 1.0),
            metallic=0.15,
            roughness=0.15,
            emission_color=(0.58, 0.2, 1.0, 1.0),
            emission_strength=5.2,
        ),
        "magenta_energy": make_principled_material(
            "Mat_MagentaEnergy",
            base_color=(1.0, 0.18, 0.62, 1.0),
            metallic=0.15,
            roughness=0.18,
            emission_color=(1.0, 0.18, 0.62, 1.0),
            emission_strength=4.5,
        ),
        "glass_shell": make_principled_material(
            "Mat_GlassShell",
            base_color=(0.45, 0.86, 1.0, 1.0),
            metallic=0.05,
            roughness=0.06,
            transmission=0.82,
            alpha=0.28,
            ior=1.5,
            emission_color=(0.05, 0.45, 0.8, 1.0),
            emission_strength=0.35,
        ),
        "poster_glow": make_principled_material(
            "Mat_PosterScreen",
            base_color=(0.06, 0.18, 0.34, 1.0),
            metallic=0.2,
            roughness=0.15,
            emission_color=(0.08, 0.62, 0.98, 1.0),
            emission_strength=1.8,
        ),
    }


def add_to_collection(obj, col):
    for c in list(obj.users_collection):
        c.objects.unlink(obj)
    col.objects.link(obj)


def create_collection(name, parent=None):
    col = bpy.data.collections.new(name)
    if parent is None:
        bpy.context.scene.collection.children.link(col)
    else:
        parent.children.link(col)
    return col


def build_core_and_glass(mats, root_col):
    core_col = create_collection("01_EnergyCore", root_col)

    # Inner glowing plasma sphere
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=3, radius=0.68, location=(0, 0, 0))
    inner_core = bpy.context.active_object
    inner_core.name = "Portal_InnerEnergyCore"
    inner_core.data.materials.append(mats["cyan_energy"])
    set_smooth(inner_core)
    add_to_collection(inner_core, core_col)

    # Swirling violet energy cage around core
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=0.84, location=(0, 0, 0))
    cage = bpy.context.active_object
    cage.name = "Portal_EnergyCage"
    wire_mod = cage.modifiers.new(name="Wireframe", type="WIREFRAME")
    wire_mod.thickness = 0.025
    wire_mod.use_replace = True
    cage.data.materials.append(mats["violet_energy"])
    add_to_collection(cage, core_col)

    # Transparent glass portal shell
    bpy.ops.mesh.primitive_uv_sphere_add(segments=48, ring_count=24, radius=1.02, location=(0, 0, 0))
    glass = bpy.context.active_object
    glass.name = "Portal_GlassShell"
    glass.data.materials.append(mats["glass_shell"])
    set_smooth(glass)
    add_to_collection(glass, core_col)


def build_mechanical_housing(mats, root_col):
    frame_col = create_collection("02_MechanicalFrame", root_col)

    # Main heavy circular portal housing (facing +Z, already in XY plane)
    bpy.ops.mesh.primitive_torus_add(
        major_radius=1.32,
        minor_radius=0.20,
        major_segments=48,
        minor_segments=16,
        location=(0, 0, 0),
    )
    housing = bpy.context.active_object
    housing.name = "Portal_MainHousing"
    housing.scale = (1.0, 1.0, 1.45)
    housing.data.materials.append(mats["dark_titanium"])
    set_smooth(housing)
    add_to_collection(housing, frame_col)

    # Inner glowing cyan aperture ring
    bpy.ops.mesh.primitive_torus_add(
        major_radius=1.08,
        minor_radius=0.032,
        major_segments=64,
        minor_segments=12,
        location=(0, 0, 0.14),
    )
    aperture = bpy.context.active_object
    aperture.name = "Portal_ApertureGlow"
    aperture.data.materials.append(mats["cyan_energy"])
    set_smooth(aperture)
    add_to_collection(aperture, frame_col)

    # Radial armor plates & pistons around the main housing (inspired by Ref Image 3)
    num_segments = 16
    for i in range(num_segments):
        angle = (i / num_segments) * math.pi * 2.0
        radius = 1.48
        x = math.cos(angle) * radius
        y = math.sin(angle) * radius

        # Armor block
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=(x, y, 0))
        plate = bpy.context.active_object
        plate.name = f"Portal_ArmorPlate_{i:02d}"
        plate.scale = (0.16, 0.24, 0.34)
        plate.rotation_euler = (0, 0, angle)
        bev = plate.modifiers.new(name="Bevel", type="BEVEL")
        bev.width = 0.015
        bev.segments = 2
        plate.data.materials.append(mats["gunmetal"] if i % 2 == 0 else mats["dark_titanium"])
        add_to_collection(plate, frame_col)

        # Radial piston cylinder between armor plates
        if i % 2 == 0:
            p_angle = angle + (math.pi / num_segments)
            px = math.cos(p_angle) * 1.44
            py = math.sin(p_angle) * 1.44
            bpy.ops.mesh.primitive_cylinder_add(
                vertices=12,
                radius=0.042,
                depth=0.42,
                location=(px, py, 0),
                rotation=(0, 0, p_angle),
            )
            piston = bpy.context.active_object
            piston.name = f"Portal_Piston_{i:02d}"
            piston.data.materials.append(mats["chrome_accent"])
            set_smooth(piston)
            add_to_collection(piston, frame_col)

            # Small cyan indicator node on outer rim
            nx = math.cos(p_angle) * 1.56
            ny = math.sin(p_angle) * 1.56
            bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=8, radius=0.032, location=(nx, ny, 0.16))
            node = bpy.context.active_object
            node.name = f"Portal_RimNode_{i:02d}"
            node.data.materials.append(mats["cyan_energy"])
            set_smooth(node)
            add_to_collection(node, frame_col)


def build_orbital_rings(mats, root_col):
    rings_col = create_collection("03_OrbitalRings", root_col)

    ring_specs = [
        ("OrbitalRing_1", 1.88, 0.032, mats["cyan_energy"], (0.35, 0.2, 0.1), 18),
        ("OrbitalRing_2", 2.18, 0.026, mats["violet_energy"], (1.05, 0.45, 0.55), 12),
        ("OrbitalRing_3", 2.46, 0.020, mats["magenta_energy"], (1.48, -0.35, 1.05), 8),
    ]

    for name, radius, tube, mat, rot, fin_count in ring_specs:
        bpy.ops.mesh.primitive_torus_add(
            major_radius=radius,
            minor_radius=tube,
            major_segments=72,
            minor_segments=12,
            location=(0, 0, 0),
        )
        ring = bpy.context.active_object
        ring.name = name
        ring.rotation_euler = Euler(rot, "XYZ")
        ring.data.materials.append(mat)
        set_smooth(ring)
        add_to_collection(ring, rings_col)

        # Add metallic clamps/fins parented to each ring so they rotate with it
        for j in range(fin_count):
            ang = (j / fin_count) * math.pi * 2.0
            fx = math.cos(ang) * radius
            fy = math.sin(ang) * radius
            bpy.ops.mesh.primitive_cube_add(size=1.0, location=(fx, fy, 0))
            fin = bpy.context.active_object
            fin.name = f"{name}_Fin_{j:02d}"
            fin.scale = (0.045, 0.018, 0.095)
            fin.rotation_euler = (0, 0, ang)
            fin.data.materials.append(mats["chrome_accent"])
            fin.parent = ring
            add_to_collection(fin, rings_col)


def build_stabilizer_arms(mats, root_col):
    arms_col = create_collection("04_StabilizerArms", root_col)

    for side, sign in [("Left", -1.0), ("Right", 1.0)]:
        # Horizontal main arm strut
        bpy.ops.mesh.primitive_cylinder_add(
            vertices=16,
            radius=0.13,
            depth=0.85,
            location=(sign * 1.92, 0, 0),
            rotation=(0, math.radians(90), 0),
        )
        strut = bpy.context.active_object
        strut.name = f"Arm_{side}_Strut"
        strut.data.materials.append(mats["dark_titanium"])
        set_smooth(strut)
        add_to_collection(strut, arms_col)

        # Circular glowing joint housing (Ref Image 1) - circular face toward +Z
        bpy.ops.mesh.primitive_cylinder_add(
            vertices=24,
            radius=0.22,
            depth=0.14,
            location=(sign * 2.38, 0, 0),
        )
        joint = bpy.context.active_object
        joint.name = f"Arm_{side}_JointHousing"
        joint.data.materials.append(mats["gunmetal"])
        set_smooth(joint)
        add_to_collection(joint, arms_col)

        bpy.ops.mesh.primitive_cylinder_add(
            vertices=24,
            radius=0.13,
            depth=0.16,
            location=(sign * 2.38, 0, 0),
        )
        joint_glow = bpy.context.active_object
        joint_glow.name = f"Arm_{side}_JointCore"
        joint_glow.data.materials.append(mats["cyan_energy"])
        set_smooth(joint_glow)
        add_to_collection(joint_glow, arms_col)

        # Vertical stabilizer leg
        bpy.ops.mesh.primitive_cylinder_add(
            vertices=16,
            radius=0.095,
            depth=1.05,
            location=(sign * 2.38, -0.62, 0),
        )
        leg = bpy.context.active_object
        leg.name = f"Arm_{side}_Leg"
        leg.data.materials.append(mats["gunmetal"])
        set_smooth(leg)
        add_to_collection(leg, arms_col)

        # Base foot pad
        bpy.ops.mesh.primitive_cone_add(
            vertices=16,
            radius1=0.28,
            radius2=0.14,
            depth=0.24,
            location=(sign * 2.38, -1.22, 0),
        )
        foot = bpy.context.active_object
        foot.name = f"Arm_{side}_Base"
        foot.data.materials.append(mats["dark_titanium"])
        set_smooth(foot)
        add_to_collection(foot, arms_col)


def build_floating_movie_panels(mats, root_col):
    panels_col = create_collection("05_MoviePanels", root_col)
    panel_group = bpy.data.objects.new("MoviePanels_Group", None)
    add_to_collection(panel_group, panels_col)

    num_panels = 8
    for i in range(num_panels):
        angle = (i / num_panels) * math.pi * 2.0
        radius = 2.75
        px = math.cos(angle) * radius
        pz = math.sin(angle) * radius
        py = math.sin(angle * 2.0) * 0.45

        # Outer metallic bezel
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=(px, py, pz))
        frame = bpy.context.active_object
        frame.name = f"MoviePanel_Frame_{i:02d}"
        frame.scale = (0.34, 0.48, 0.025)
        frame.rotation_euler = (0, -angle + math.pi / 2.0, 0)
        frame.data.materials.append(mats["chrome_accent"])
        frame.parent = panel_group
        add_to_collection(frame, panels_col)

        # Inner glowing screen
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=(px, py, pz))
        screen = bpy.context.active_object
        screen.name = f"MoviePanel_Screen_{i:02d}"
        screen.scale = (0.29, 0.43, 0.032)
        screen.rotation_euler = (0, -angle + math.pi / 2.0, 0)
        screen.data.materials.append(mats["poster_glow"])
        screen.parent = panel_group
        add_to_collection(screen, panels_col)


def setup_render_preview():
    scene = bpy.context.scene
    engines = [e.identifier for e in bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items]
    if "BLENDER_EEVEE_NEXT" in engines:
        scene.render.engine = "BLENDER_EEVEE_NEXT"
    elif "BLENDER_EEVEE" in engines:
        scene.render.engine = "BLENDER_EEVEE"
    else:
        scene.render.engine = "CYCLES"
        scene.cycles.samples = 16
        scene.cycles.use_denoising = True
    scene.render.resolution_x = 960
    scene.render.resolution_y = 640
    scene.render.filepath = PREVIEW_PATH

    # Dark space world
    world = bpy.data.worlds.new("SpaceWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.012, 0.02, 0.045, 1.0)
        bg.inputs["Strength"].default_value = 0.8

    # Camera
    bpy.ops.object.camera_add(location=(0, 0.35, 9.2), rotation=(math.radians(85), 0, 0))
    cam = bpy.context.active_object
    cam.name = "PreviewCamera"
    # Point camera at origin
    direction = Vector((0, 0, 0)) - cam.location
    cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam

    # Lights for preview render
    bpy.ops.object.light_add(type="POINT", location=(3.5, 2.5, 4.5))
    key = bpy.context.active_object
    key.data.energy = 320
    key.data.color = (0.1, 0.8, 1.0)

    bpy.ops.object.light_add(type="POINT", location=(-3.5, -2.0, 3.5))
    fill = bpy.context.active_object
    fill.data.energy = 240
    fill.data.color = (0.6, 0.2, 1.0)


def main():
    clear_scene()
    mats = create_materials()
    root_col = create_collection("CinematicPortal")

    build_core_and_glass(mats, root_col)
    build_mechanical_housing(mats, root_col)
    build_orbital_rings(mats, root_col)
    build_stabilizer_arms(mats, root_col)
    build_floating_movie_panels(mats, root_col)

    # Save .blend file
    bpy.ops.wm.save_as_mainfile(filepath=BLEND_PATH)

    # Export .glb (exclude preview camera & lights by selecting only portal objects)
    bpy.ops.object.select_all(action="DESELECT")
    for obj in bpy.data.objects:
        if obj.type in {"MESH", "EMPTY"}:
            obj.select_set(True)

    bpy.ops.export_scene.gltf(
        filepath=GLB_PATH,
        export_format="GLB",
        use_selection=True,
        export_apply=True,
        export_materials="EXPORT",
        export_yup=True,
    )

    # Setup and render preview image
    setup_render_preview()
    bpy.ops.render.render(write_still=True)

    print("SUCCESS: Exported", GLB_PATH)
    print("SUCCESS: Saved", BLEND_PATH)
    print("SUCCESS: Rendered", PREVIEW_PATH)


if __name__ == "__main__":
    main()
