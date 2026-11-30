---
name: hatch-pet
description: Hatch a brand-new custom companion pet (Codex-compatible spritesheet + pet.json) for the Antigravity Pet plugin using image generation and automatic spritesheet packing. Use when the user asks to hatch, create, generate, or design a custom pet or companion character.
---

# Hatch a Custom Pet (`/hatch-pet`)

This skill guides you to hatch a custom animated companion pet that works natively in **Antigravity Pet** (and is also compatible with the **Codex Pets v1 8×9 `192×208`** spritesheet format).

## Output Location

Save every hatched pet into its own kebab-case folder inside the Antigravity Pet data directory:

```text
~/.gemini/antigravity/sidecar_data/antigravity-pet/pet/data/pets/<pet-id>/
├── pet.json
└── spritesheet.png
```

## Procedure

### Step 1: Design & Generate the 4×2 Pose Grid Image

Use the `image-generator` subagent to generate a single clean **4 columns × 2 rows** character pose sheet on a **flat pure bright-magenta (`#FF00FF`) or pure white (`#FFFFFF`) solid background** (NO floor shadows, NO grid lines, NO labels/text, NO overlapping limbs between cells):

- **Row 1 (4 poses, left to right)**:
  1. `idle`: relaxed front-facing standing pose
  2. `walk-1`: walking step right (mid-stride)
  3. `waving`: cheerful wave / greeting pose
  4. `jumping`: joyful victory jump with sparkles
- **Row 2 (4 poses, left to right)**:
  5. `working`: focused coding / typing pose
  6. `review`: inspecting / reading with curiosity
  7. `waiting`: thoughtful / head-tilted thinking pose
  8. `failed`: surprised / sweat-drop flustered pose

Keep the character proportions, outfit, colors, and chibi/pixel style 100% consistent across all 8 cells, centered with generous padding in every cell.

### Step 2: Pack into a Standard Codex-Compatible 8×9 (`1536×1872`) Spritesheet

Run the bundled packer script [build_sheet.py](./scripts/build_sheet.py) against the generated image:

```bash
python3 ./scripts/build_sheet.py \
  --input "/path/to/generated_grid.png" \
  --id "<pet-id>" \
  --name "<Display Name>" \
  --desc "<Short description>" \
  --out-dir "$HOME/.gemini/antigravity/sidecar_data/antigravity-pet/pet/data/pets/<pet-id>"
```

What `build_sheet.py` automatically does:
1. Removes the uniform background via corner flood-fill + anti-aliased edge feathering to clean alpha transparency.
2. Slices the 4×2 grid into 8 individual pose sprites, normalizes scale/feet alignment to `192×208` px cells.
3. Synthesizes smooth multi-frame animation cycles (bobbing, walking bounce, left-facing mirrored walk, wave sway, jump arc, error jitter) across all 9 standard Codex v1 rows (`1536×1872` PNG).
4. Writes `pet.json` with `spriteVersionNumber: 1` and `spritesheetPath: "spritesheet.png"`.

### Step 3: Present the Newly Hatched Pet

Confirm `pet.json` and `spritesheet.png` exist, then tell the user their new pet is ready in the **Wardrobe (`🐾`)** of `[Pet](sidecar://antigravity-pet/pet/)` (it auto-discovers on the very next poll without restarting Antigravity!).
