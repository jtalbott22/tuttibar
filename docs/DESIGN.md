# Design notes

These notes come from the 2025 provisional patent application, rewritten in plain language. The application has lapsed. It's here so the idea stays public and you have something to build on.

## The problem

A single clamp resists rotation through friction alone. Anything mounted out in front becomes a lever working against that clamp, so mounts slip, sag and rattle.

## The idea

Rest the platform on three points: handlebar left, handlebar right, stem. A load out front pushes the bar arms down and tries to lift the stem arm. The stem strap holds that in tension, so nothing depends on clamp friction.

![Three-point layout](images/three-point.webp)

## How it's put together

![Exploded view](images/exploded.webp)

- **Body.** Two side arms and one rear arm around a center block. The underside of the block is hollow, to clear stem faceplates and bolts.
- **Arms.** 32 mm wide and 24 mm tall, flat on the top so they print without supports.
- **Slip Stands.** Rings that slide onto each arm. The bottom is shaped for a round or a flat bar, and the height sets the clearance. A 7.8 mm groove around the outside keeps the zip tie from walking.
- **Front.** Either a 230 mm × 32 mm accessory bar, or a cradle with two strap slots for a cylindrical speaker.

![Spacer heights](images/spacer-heights.webp)

## Why it prints so cleanly

Everything shares one flat top plane, and that plane goes on the bed. The curves rise from it and stay printable without support, and the hollow opens upward. Early versions needed a support block (`archive/2025-02-tuttibar-17/Tutti-Support.stl`). Later ones don't.

The mid-2025 parts had sealed voids inside the arms. The current ones are solid models and leave the inside to your slicer's infill. `lc-tt-boom.stl` is the August 2025 model with those voids filled in, to match the rest.

## Ideas nobody has built yet

From the original write-up, free for the taking: quick-release clamps, sliding or telescoping height, a rail for bags and boxes, a bottle bracket, a built-in lock, built-in lights or a battery, fits for scooters, wheelchairs and strollers.

## Coordinates

`tools/build_models.py` puts every part in one frame: X along the handlebar, Y up, Z forward, arm underside at Y = 0, handlebar centerline at Z = 0. Any body and any spacer line up without adjustment.
