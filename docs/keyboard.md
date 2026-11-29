# Keyboard navigation

The master-detail lists — **Components**, **Events**, **Requests** and
**Server** — and the **Timeline**'s stream can be driven from the keyboard.

## Getting into a list

`Tab` moves into the list and lands on the row that is currently open: the
selected row, or the first one when nothing is selected yet. That is one
press, not one per row, and the next `Tab` leaves the list again. Clicking a
row puts the cursor there too.

## Moving

| Key | Moves the cursor |
|---|---|
| `↑` / `↓` | One row |
| `Page Up` / `Page Down` | As many rows as the pane shows, less one for context |
| `Home` / `End` | First / last row |

A page is measured against the pane you actually have, so it follows the
split divider when you drag it.

Movement stops at the ends of the list rather than wrapping around — the last
row does not lead back to the first.

Wireprobe claims only the bare keystroke. Hold `Ctrl`, `Alt`, `Shift` or `⌘`
and the arrow goes to the browser, and while you are typing in a filter field
the arrows belong to that field.

## The detail follows the cursor

Moving the cursor selects the row, exactly as clicking it would, so arrowing
down a list reads each row's detail in turn.

| Tab | What follows the cursor |
|---|---|
| **Components** | The state pane. Reading it is local: walking the tree sends nothing to your server |
| **Events** | The payload, with **Dispatch again** under it. Nothing is re-fired until you press that button |
| **Requests** | The request's detail. The newest request is already open before you select anything |
| **Timeline** | The row's details. `Enter` or `Space` opens them for the row you are on, and `Esc` closes them |
| **Server** | The query's details, under its row. `Enter` or `Space` closes the row you are on. The **Performance** list works the same way |

## Where the cursor does not go

- In **Components** the cursor walks the rows you can see: a collapsed
  subtree is stepped over, and a name filter narrows what it moves through.
  The arrow keys move between rows; collapsing and expanding a row is a click
  on its chevron.
- The **Diagnostics** connection log has no cursor. There is nothing to
  select in it; scroll it with the wheel or the scrollbar.
