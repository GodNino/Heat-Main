# HEAT design rules

Read this file before you build, change or review ANY screen, component or style.
It applies to every person and every Claude working in this repo (Gaby, Diego and their Claudes).
Source: HEAT UI/UX Style Guide v2 plus the changes agreed since. If a rule here and the app disagree, the rule wins, and the app is fixed in its own commit.

## How to work

- Mockup first. For anything new or visibly different, show a mockup (HTML or image) and wait for a yes before touching the app. Gaby can waive this for a specific change.
- Decisions about how HEAT looks and behaves belong to Gaby. Propose, do not decide.
- One change = one commit, so any change can be reverted alone. Say in the commit message what it changes.
- Work on your own branch (`dev-gaby`, `dev-diego`). Never commit to `main` directly. Merge to `main` only through a Pull Request that the other person reviews.
- Never type colors, sizes or spacing that are not in this file. If you need something new, propose it as an addition here first.
- Be honest about what you could not check (a phone, dark mode, the employee view). Say so instead of assuming.
- Keep on-screen text plain, short and friendly. Say what the person can do next. No jargon, no blame.

## The rules

| Element | Rule |
| --- | --- |
| Buttons | 30 px tall, 12 px text, weight 600, fully rounded. One size everywhere. Primary = cobalt (the main colour), no outline; other buttons have a thin outline. Only ONE primary button per screen. Importance is colour, never size. |
| Chips and filters | 30 px tall, 12 px text. The selected chip is dark with white letters. |
| Text tabs | The main parts of a screen (Side work, Floor plan, Setup, History): 14 px, 600, in one row 44 px tall with a thin line under it and a 3 px dark line under the chosen one. No pills. The day and service sit at the end of the row, 30 px (on a phone: a second row). |
| What's missing | One box above the work: a 20 px bold title, one muted sentence, the screen's one cobalt button. Under it, one line for each thing missing: a small red !, what it is in bold, and the button that fixes it. Never a stack of red bars. |
| Rows and options | Expandable rows, Words rows and quiz answers: 36 px tall, 13 px text. |
| Section names | Dark chip, white bold uppercase, 26 px tall, 11 px text (Standards, Our story). Our story chips carry a small lime dot. Inside cards use a bold dark label. |
| Text boxes | 40 px tall, 14 px text, thin light outline (`--c-line-5`), 14 px corners. Long boxes start at two lines and grow with their text. Label: 12 px, 600, muted, 4 px above. On a touch screen the box being typed in goes to 16 px, because iPhones zoom the page below that. |
| Search | Same size and outline as a text box, fully rounded. |
| Spacing | Only 14 px between blocks, 16 px padding inside cards, 20 px for the biggest breaks. No fourth value. |
| Dividers | Solid, 1 px, line color. Never dotted or dashed. |
| Saved message | Green pill with a check, centered on screen, fades after about 3 seconds. |
| Error message | Red bar right under the top bar, with an x to close it; it never covers the middle of the screen. In a pop-up it sits at the top of the pop-up. Use `<Notice text={error} error />`. Says what happened and what to do. |
| Help text | Behind a round (i) next to the title. One sentence. Never hide a safety warning behind it. |
| Allergens | Always lime (in every theme, even though the main colour is cobalt), always with codes (GLU, SHL, SES...) and the "confirm with the kitchen" line. Lime is a small dot, never a filled block (agreed Dec 2026): codes are white chips with a lime dot, allergen labels are the dark section chip with a lime dot, boxes are white with a lime edge. On event menus a dish shows "N allergens" (tap for the codes); a dish a guest is allergic to is flagged red and never hidden. |
| Back button | Top-left, same place every time. |
| Cobalt (main colour) | Means "this is the main thing": primary action, selected state, the current page in the side menu. Lime is kept only for allergens. Nothing else is colorful unless it signals pass or fail. |

Known, intentional exceptions: the round arrows that move between dishes are round icon buttons; text boxes are 40 px (see above).

## Type

- IBM Plex Sans for everything people read (400, 600, 700). IBM Plex Mono only for small labels such as codes and pronunciations.
- Screen title 24 bold. Card title 20 bold. Body 16. Buttons and chips 12 semi-bold. Section label 11 bold caps.

## Color

- Never write a color value in a screen. Use the tokens in `app/globals.css` (`--lime` (now the main colour, cobalt), `--c-heat`, `--c-bg`, `--c-surface`, `--c-text`, `--c-muted`, `--c-line-5`, `--c-pass`, `--c-fail` and their dark values).
- Palette: Cobalt (agreed Dec 2026), in the app, on the homepage, on the sign-in screen and in the invite email. Lime is used ONLY for allergens.
- Light: main #2F5BEA (text on it white), page #F5F7FA, surface #FFFFFF, line #DFE5EE, text #101828, muted #5D6B82, pass #1E7A46, fail #B5301C.
- Dark: main #6E8EFF (text on it dark), page #0C111C, surface #131A28, line #283246, text #EEF2F8, muted #98A3B8, pass #5CCB8A, fail #FF6A52.
- Allergens: lime #C7F23A with dark text, the same in light and dark. Allergen boxes reset the main colour back to lime, so a lime token inside them stays lime.
- Every screen must work in light AND dark, with the same layout. Only token values change.
- Section colours (agreed Dec 2026, Tonight): each floor section has its own soft colour, `--sec-1` … `--sec-10` (purple, teal, coral, blue, amber, pink, green, slate, violet, cyan; section 11 starts again), with a fill, a line and an ink value for light and dark. Use them only to tell sections apart. On the map each section is one soft area behind its tables, like a marker (the line colour at 17%), with white tables and dark numbers. In a list it is a solid round number, and in the side work table a 4 px bar down the side of the person's row. The same section keeps its colour in all three and on the printed floor plan. Something without a server is red text. Tables in no section stay faint grey. Never use them for buttons or selection: that stays cobalt and dark.

## Cards

- The dish card is the model for any new card: photo, short context line, labeled facts, one lime allergen box.
- Card padding 16, 12 between facts, 14 between the card and the next block. Soft corners, thin line border.
- If a new card needs a new look, it probably needs a new place in the app, not a new style.

## Phone first

- Design at 375 px width. Desktop shows the same screens in a centered column or a wider grid, never a layout people have to relearn.
- Check every change at 375 px (and 390 px) and on desktop. Nothing may be wider than the screen: no sideways page scroll, no clipped buttons, no names that wrap letter by letter.
- Tap targets: keep the look, but make the tappable area about 44 px.

## Before anything ships (checklist)

1. All buttons 30 px / 12 px. Only one primary (cobalt) button on the screen.
2. Chips 30 px; the selected one is dark with white letters.
3. Rows, Words rows and quiz options 36 px / 13 px.
4. Spacing uses only 14 / 16 / 20 px.
5. Section names use the section chip (or the bold card label inside cards).
6. Dividers are solid and thin.
7. Saved uses the centered pill; errors use the bar under the top bar.
8. Help text is behind an (i); safety warnings stay visible.
9. Colors come from tokens. Checked in light and dark.
10. Checked at phone width and on desktop. Nothing overflows.
11. Checked in Spanish too when the screen has text (no English left over, no cut-off labels).
12. The change is its own commit and can be reverted alone.

## How CSS changes are made in this repo

`app/globals.css` is large and already carries override blocks. Add a NEW block at the end instead of editing old ones. Use the same strong selector (`:root:root:root:root:root:root:root ...`) and put a comment above the block: what it does and "To undo, revert the commit that added this block". Keep each block to one purpose.

## Open design decisions (do not invent answers, ask Gaby)

From the October 2026 app audit, still undecided:
- Sub-navigation: proposed rule is up to three items = segmented control (one line, 36 px); four or more = 30/12 chips that scroll sideways.
- The Team accordion bars (Name & role, Can change, Assign study) are not in the guide yet.
- Role colors on the Schedule: every role needs its own hue (Bartender and Server look alike today).
- Whether Sign out moves from the top bar into the side menu.
