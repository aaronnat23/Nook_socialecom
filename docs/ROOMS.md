# 3D rooms

Everyone gets a room of their own at **My Space → 3D room** (`/me/room`). They choose square or
rectangle, give rough dimensions, and start from one of eight templates. Products from the shops can
be placed in it at their real size. The three top-level destinations are unchanged.

## How sizes work

- The room and everything in it are measured in metres. Products are measured in centimetres.
- A shop sets a product's shape, width, height, depth and colours in the product form ("Its real
  size"). It is stored in `products.model`, with optional overrides per variant SKU.
- Someone placing a product cannot resize it. If a saved room disagrees with the shop's current
  size, the shop wins when the room opens. Basics that are not sold by a shop can be resized.
- A product without measurements cannot be placed, and the interface says why.
- The shape is the closest match from a built-in set, not a scan of the product. Prints and posters
  use the real product photo.

The sizes given to the 24 sample products are estimates written for the demo.

## Where things are

| Part                          | Path                                                 |
| ----------------------------- | ---------------------------------------------------- |
| Page, panels, setup           | `apps/web/components/room/`, `apps/web/app/me/room/` |
| Furniture shapes              | `apps/web/lib/room/models.ts`                        |
| Template rooms                | `apps/web/lib/room/templates.ts`                     |
| Lighting moods                | `apps/web/lib/room/moods.ts`                         |
| Fit checks, placing, resizing | `apps/web/lib/room/layout.ts`                        |
| Rendering                     | `apps/web/lib/room/engine/`                          |
| Saving (`GET`/`PUT /me/room`) | `apps/api/app/main.py`, migration `0007_rooms.py`    |

Signed-out rooms stay in the browser and move to the account on sign-in, unless the account already
has one. Saves carry a revision number, so two devices cannot silently overwrite each other.

## Lighting

While something moves, light bounces are ray traced into a small grid of probes and used for soft
fill, with shadow maps for the sun and lamps. On computers, once the view is still, a path tracer
refines the picture in small slices, and photos use it too. A graphics chip that is too slow for it
keeps the drawn picture. Needs WebGL 2; without it the page explains the problem and the lists still
work.

Phones and tablets always show the drawn picture, photos included: fewer lamps cast shadows, and one
sharper frame is drawn once the view is still. Nothing is drawn after that until something changes. If
frames take too long, the picture is drawn at a lower resolution. The levels are the `SPECS` table in
`apps/web/lib/room/engine/engine.ts`.

## Redrawing the template pictures

After changing a template, render its picture again. In development, open `/me/room` and run this in
the browser console, then save the file as `apps/web/public/images/rooms/<id>.webp`:

```js
await nookOpen('autumn');
nookRoom.setInset(0, 0);
const url = URL.createObjectURL(await nookRoom.photo(1280, 1120, 320));
Object.assign(document.createElement('a'), { href: url, download: 'autumn.webp' }).click();
```

Then run `python scripts/build-images.py` to remake the smaller copies.
