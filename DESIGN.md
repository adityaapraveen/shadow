# Shadow desktop design

The start screen pairs a working in-memory copy demonstration with the action to create a real sample. The preview compares the bytes of two separate arrays. It never uses the native bridge. The installed desktop app asks for approval before running a file copy or controlling VLC. Returning users see saved workflows and their scoped paths.

## Shared design

The desktop and site templates use the same hero, typography, glass preview and interactive steps. The Python renderer assembles static HTML at build time. Scripts and styles are local. The app keeps its restricted WebKit content policy. No component runtime or font service is needed.

The mark uses three slanted strokes. A dark ink background and ice-blue highlights frame the file preview. A procedural canvas shades the wave once, then a compositor transform moves it. The animation direction draws on [React Bits Aurora](https://reactbits.dev/backgrounds/aurora), [Magic UI Blur Fade](https://magicui.design/docs/components/blur-fade) and [Motion Primitives Text Effect](https://motion-primitives.com/docs/text-effect). The artwork, icons and transitions are implemented locally. Reduced motion disables movement and the preview delay.

## Interaction

Keep the primary action visible, provide text for every outcome, and make keyboard focus clear. The navigation wraps at small widths and the permission panel moves below the editor. Native window testing targets Kubuntu Wayland. Playwright's narrow viewport tests cover layout, not mobile OS support.
