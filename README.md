<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/images/ready-to-ride.webp">
    <img src="docs/images/print-to-ride.gif" alt="A red Tuttibar prints layer by layer, flips over, lands on a road bike's handlebar and stem, then a phone, light and camera mount onto it" width="800">
  </picture>
</p>

<h1 align="center">Tuttibar</h1>

<p align="center"><b>A bike mount you print at home. Straps on at three points, carries your speaker, lights, camera and phone.</b></p>

<p align="center">
  <a href="https://tuttibar.com">See it in 3D at tuttibar.com</a> ·
  <a href="https://github.com/jtalbott22/tuttibar/releases/latest">Download everything</a> ·
  <a href="docs/BUILD.md">Print and install guide</a> ·
  <a href="#have-one-made">Have one made</a>
</p>

Most handlebar mounts are one clamp with your stuff hanging off it. The only thing stopping it from rotating is how hard you tightened the screw. A Tuttibar rests on the left bar, the right bar **and the stem**, like a tripod. To tip forward it would have to lift off your stem, and it's strapped to that too.

It prints flat, with no supports and no brim, and goes on with zip ties.

<p align="center">
  <img src="site/public/media/cockpit.webp" width="256" alt="Rider's view of an e-bike with a speaker and display on a Tuttibar">
  <img src="site/public/media/bar-on-road-bike.webp" width="266" alt="A black TT-Bar strapped to a road bike">
</p>

## Pick your part

Two stem lengths, two fronts. Click a file to spin it around in GitHub's 3D viewer.

| | Long stem (road, gravel) | Short stem (mountain, e-bike) |
|---|---|---|
| **Extra bar**<br>230 mm long, 32 mm thick, for lights, cameras, phones | <img src="docs/images/tt-bar.webp" width="300" alt="Red TT-Bar on a road bike"><br>[**tt-bar.stl**](models/tt-bar.stl)<br>217 g, 231 × 177 mm on the bed | <img src="docs/images/lc-tt-bar.webp" width="300" alt="Orange lc-tt-bar on a flat bar"><br>[**lc-tt-bar.stl**](models/lc-tt-bar.stl)<br>192 g, 231 × 137 mm |
| **Speaker cradle**<br>for UE Boom, Skullcandy Terrain and other can-shaped speakers | <img src="docs/images/tt-boom.webp" width="300" alt="Blue TT-Boom on a road bike"><br>[**tt-boom.stl**](models/tt-boom.stl)<br>124 g, 173 × 144 mm | <img src="docs/images/lc-tt-boom.webp" width="300" alt="Green lc-tt-boom on a flat bar"><br>[**lc-tt-boom.stl**](models/lc-tt-boom.stl)<br>98 g, 143 × 103 mm |

`lc` is for lower case: the little t's.

You also need **three spacers** ("Slip Stands"), printed in TPU so they grip the bar without scratching it:

| Your handlebar | Low | Medium | Tall |
|---|---|---|---|
| Round | [2 mm](models/slipstand-bar-2mm.stl) | [10 mm](models/slipstand-bar-10mm.stl) | [18 mm](models/slipstand-bar-18mm.stl) |
| Flat aero top | [2 mm](models/slipstand-aero-2mm.stl) | [8 mm](models/slipstand-aero-8mm.stl) | [18 mm](models/slipstand-aero-18mm.stl) |

## Print it

| | Bar or Boom | Spacers |
|---|---|---|
| Material | PLA (PETG or ASA for hot climates) | TPU |
| Nozzle | 0.6 mm | 0.6 mm |
| Layer height | 0.15 mm | 0.2 mm |
| Walls | 3 | 5 |
| Infill | 20% | 20% |
| Nozzle / bed | 190 / 52 °C | 210 / 45 °C |
| Supports, brim | none | none |

Those are the settings saved in my own Bambu A1 project files, which are in [`print/`](print). The STLs are already turned the right way: flat face down, hollow side up.

Then buy six **7.6 mm wide heavy-duty zip ties** (they fit the groove in the spacers exactly) and, for the Boom, two hook-and-loop straps. Full walkthrough: [docs/BUILD.md](docs/BUILD.md).

> [!WARNING]
> This is a homemade part on something you ride. Tug it hard before every ride, and keep it clear of cables, brakes and your steering.

## What's in here

| Folder | |
|---|---|
| [`models/`](models) | Print-ready STLs, all watertight |
| [`source/`](source) | Original Fusion files (`.f3d`) |
| [`print/`](print) | Bambu Studio plates and printer profile |
| [`archive/`](archive) | Early versions, back to the February 2025 prototype |
| [`docs/`](docs) | [Build guide](docs/BUILD.md) and [design notes](docs/DESIGN.md) |
| [`site/`](site) | Source for tuttibar.com (three.js, no framework) |
| [`tools/`](tools) | Script that makes the STLs and web models from the CAD exports |

## Change it

Bikes are weird and yours probably is too. Fat bars, sloped stems, integrated cockpits, wheelchairs, strollers, golf carts: redraw it and [open a pull request](CONTRIBUTING.md) so the next person doesn't have to.

Things I'd love to see:

- A quick-release that replaces the zip ties
- A bottle cage or bag adapter
- A STEP export and a parametric version, where you type in your stem length
- Fits for bars I've never seen

## Have one made

No printer? Email [info@tuttibar.com](mailto:info@tuttibar.com) with your bike and a color and I'll tell you what it costs to make and ship one.

## The story

I wanted a speaker on my bike that didn't rattle, slip or look like an afterthought. That started in 2017. Many versions later I ran a small shop and filed a provisional patent. Then I decided I'd rather you just have it. The patent application has lapsed and the design is open hardware.

*Tutti* is Italian for "all". My last name has two T's. The bar has two T's. It worked out.

Joshua Talbott · [YouTube](https://www.youtube.com/@TheRealTuttibar) · [Instagram](https://www.instagram.com/therealtuttibar)

## License

Hardware designs, documentation and photos: [CERN-OHL-P v2](LICENSE), a permissive open hardware license. Print it, change it, sell it. Keep the notices.
Website code in `site/`: [MIT](site/LICENSE).
