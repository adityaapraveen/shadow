# Shadow desktop design

## Product goal

A user should be able to find a saved workflow, understand exactly what it will affect, and see whether it worked. Start with a 1120 × 780 Kubuntu desktop window and preserve the flow down to the app's minimum width.

## Layout and states

- The dark left rail has Workflows and Activity. The workspace content owns the heading and any action that starts the current task.
- Workflows shows an informative empty state or a grid of real saved records. Each card shows its approved folder route and run action.
- Teaching uses a form beside the folder scope card, with the source folder as the default destination. Review replaces the form with a read/prepare/verify summary and explicit consent.
- Running asks for the source file and destination filename. The approved folder pair stays visible in the scope card. It shows progress in the same card and exposes Stop while cancellation may be useful. Activity records verified, failed, stopped and interrupted states with text and timestamps.
- Narrow windows stack the permission card below the form. The keyboard order follows the reading order. Focus, errors, consent and progress must be visible. Status always uses a word as well as color.

## Visual system

- Ink #192620, muted #52625A, canvas #F5F5EE, surface #FDFDF8, separator #DCE1D6.
- Rail #1B2C25 and action #D4EFAC. Use the accent for a screen's main action and focus support.
- Inter with system fallbacks. Compact 13–14 px controls and copy, 20 px card titles, 43 px desktop page titles. Avoid downloadable assets and fonts in the app.
- Cards use 13 px radius and subtle borders. Buttons and fields use 8 px radius. Keep generous canvas margins and tighter spacing within form controls.
- Use content-bearing file and workflow illustrations sparingly. No fabricated activity, time savings, badges or counts.

## Method

Google Labs' prompt-enhancement guidance emphasizes platform, structure, interaction states and a reusable design system. These principles informed this local implementation. Stitch generation was unavailable through the connected tools. [Google Labs Stitch Skills](https://github.com/google-labs-code/stitch-skills) · [Prompt enhancement](https://github.com/google-labs-code/stitch-skills/blob/main/plugins/stitch-utilities/skills/enhance-prompt/SKILL.md)
