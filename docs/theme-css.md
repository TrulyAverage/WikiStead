# CSS in themes

Most of a theme is settings. For what they do not cover, admins can write CSS in the same editor, under **CSS**. This page says what that CSS can do and which names it can rely on.

## What CSS can do

- It counts on the pages of a wiki, on top of the settings. Lists, the search and other screens keep the settings alone.
- It only reaches what is between the bar at the top and the footer. WikiStead puts that limit in front of every rule.
- Images are images of the wiki, written by name: `url("star.png")`. Addresses of other websites are refused, and so are `@import` and `@font-face`.
- Fonts are those of the settings, by name: `font-family: "Lora"`. Fonts that devices have can be used as well.
- `@media`, `@container`, `@supports`, `@starting-style`, `@keyframes` and nested rules work.
- It can have 100 KB.

A theme with a mistake in its CSS cannot be published. The editor names the line and says what to do instead. What a browser does not know, or what makes pages harder to read, is only a hint.

Every reader can switch the look of a theme off in the bar. An operator of the website can [switch the CSS of a wiki off](hosting.md#10-if-anyone-can-make-a-wiki).

## Names to rely on

These names keep their meaning when WikiStead is updated. Text has no classes of its own, so use the names of HTML for it, such as `.ws-page h2`, `.ws-page blockquote` or `.ws-page th`.

Other names that start with `ws-` can change at any time. Above all, `.ws-v1`, `.ws-v2` and so on are counted anew for every version of a page. The editor gives a hint when CSS uses one of them.

Two names are there for `@container`. `ws-area` has the width of the wiki, and `ws-page` that of the text.

### Around the page

| Class | What it is |
|---|---|
| `.ws-area` | Everything between the bar at the top and the footer |
| `.ws-layout` | The grid that holds the header, the menu and the page |
| `.ws-header` | The part with the name of the wiki |
| `.ws-name` | The name, which is a link to the home page |
| `.ws-logo` | The logo in front of the name |
| `.ws-description` | The description of the wiki below its name |
| `.ws-menu` | The menu of the wiki |
| `.ws-fold` | What opens the menu on phones |
| `.ws-links` | The list of links in the menu |
| `.ws-group` | A menu entry that opens a list of more links |
| `.ws-sheet` | The surface with the title, the page and the links below it |
| `.ws-about` | The description of the wiki on its home page |

### Text

| Class | What it is |
|---|---|
| `.ws-page` | What people wrote, without the title |
| `.ws-missing` | A link to a page that does not exist yet |
| `.ws-code` | A block of code |
| `.ws-table` | The box around a table, which scrolls if the table is too wide |
| `.ws-cell-center`, `.ws-cell-right` | Cells of a table whose text is centered or on the right |
| `.ws-toc` | The table of contents |
| `.ws-note` | The number of a footnote in the text |
| `.ws-notes` | The footnotes at the end of the page |

### Elements

| Class | What it is |
|---|---|
| `.ws-box` | A box |
| `.ws-infobox` | An info box |
| `.ws-title` | The title of a box, an info box or a tab |
| `.ws-collapsible` | A part that people can open and close |
| `.ws-columns`, `.ws-column` | Columns, and one of them |
| `.ws-tabs`, `.ws-tab` | Tabs, and what one of them shows |
| `.ws-tablist` | The row of buttons above the tabs. It is only there once scripts run |
| `.ws-gallery` | A gallery |
| `.ws-image` | An image with its caption |
| `.ws-own` | An element that this wiki made. Each one also has a class with its name, such as ws-own-character-card |
| `.ws-notice` | The note in place of an element that cannot be shown |
| `.ws-missing-file` | The note in place of an image that does not exist |

### What authors chose for an element

| Class | What it is |
|---|---|
| `.ws-tinted` | It has a color, from the list or of its own |
| `.ws-color-red`, `.ws-color-orange`, `.ws-color-yellow`, `.ws-color-green`, `.ws-color-teal`, `.ws-color-blue`, `.ws-color-purple`, `.ws-color-pink`, `.ws-color-gray` | Its color from the list |
| `.ws-spacing-none`, `.ws-spacing-small`, `.ws-spacing-medium`, `.ws-spacing-large` | Its space inside |
| `.ws-border-thin`, `.ws-border-thick` | Its line |
| `.ws-align-left`, `.ws-align-center`, `.ws-align-right` | Where it stands |
| `.ws-phone-stack`, `.ws-phone-shrink`, `.ws-phone-hide` | What phones do with it: full width, the same width as elsewhere, or not at all |

## Custom properties

Each of these can be read with `var()` and set for everything or for a single part. Most of them belong to a setting. If CSS sets one, the editor says so next to that setting.

Many properties are empty while their setting has its usual value, so give `var()` a second value: `var(--ws-heading-ink, #222)`.

| Property | What it is |
|---|---|
| `--ws-accent` | The color of an element, which its background, line and title use |
| `--ws-gap` | The space inside an element, and between columns or images |
| `--ws-ink` | The setting “Text” |
| `--ws-soft-ink` | The setting “Soft text” |
| `--ws-paper` | The setting “Page” |
| `--ws-line` | The setting “Lines” |
| `--ws-link` | The setting “Links” |
| `--ws-missing` | The setting “Links to missing pages” |
| `--ws-code-paper` | The setting “Behind code” |
| `--ws-color-red` | The setting “Red” |
| `--ws-color-orange` | The setting “Orange” |
| `--ws-color-yellow` | The setting “Yellow” |
| `--ws-color-green` | The setting “Green” |
| `--ws-color-teal` | The setting “Teal” |
| `--ws-color-blue` | The setting “Blue” |
| `--ws-color-purple` | The setting “Purple” |
| `--ws-color-pink` | The setting “Pink” |
| `--ws-color-gray` | The setting “Gray” |
| `--ws-body-font` | The setting “Font of text” |
| `--ws-body-size` | The setting “Size of text” |
| `--ws-body-leading` | The setting “Space between lines” |
| `--ws-heading-font` | The setting “Font of headings” |
| `--ws-heading-ink` | The setting “Color of headings” |
| `--ws-heading-scale` | The setting “Size of headings” |
| `--ws-heading-weight` | The setting “Weight of headings” |
| `--ws-heading-stretch` | The setting “Width of headings” |
| `--ws-heading-case`, `--ws-heading-caps` | The setting “Capitals in headings” |
| `--ws-backdrop` | The setting “Behind the page” |
| `--ws-header-paper` | The setting “Background of the header” |
| `--ws-header-ink` | The setting “Text in the header” |
| `--ws-header-space` | The setting “Space above and below the name” |
| `--ws-header-height` | The setting “Least height of the header” |
| `--ws-header-line` | The setting “Line below the header” |
| `--ws-name-size` | The setting “Size of the name” |
| `--ws-name-place` | The setting “Place of the name” |
| `--ws-description` | The setting “Show the description” |
| `--ws-logo-size` | The setting “Height of the logo” |
| `--ws-menu-paper` | The setting “Background of the menu” |
| `--ws-menu-ink` | The setting “Links in the menu” |
| `--ws-menu-space` | The setting “Space between links” |
| `--ws-page-width` | The setting “Width of the page” |
| `--ws-page-space` | The setting “Space inside the page” |
| `--ws-page-gap` | The setting “Space around the page” |
| `--ws-page-place` | The setting “Place of the page” |
| `--ws-page-corners` | The setting “Round corners of the page” |
| `--ws-page-border` | The setting “Line around the page” |
| `--ws-page-border-ink` | The setting “Color of the line around the page” |
| `--ws-page-shadow` | The setting “Shadow of the page” |
| `--ws-tint` | The setting “Strength of colored boxes” |
| `--ws-corners` | The setting “Round corners of boxes” |

Your own properties can have any other name that does not start with `--ws-`.

## Examples

### A round info box

The corners also cut off the image at the top.

```css
.ws-infobox {
  border-radius: 24px;
  overflow: hidden;
}
```

### A menu that stays in view

The menu sticks to the top of the window while people scroll. The last rule keeps it from covering what they reach with the keyboard.

```css
.ws-layout {
  display: flex;
  flex-direction: column;
}
.ws-menu {
  position: sticky;
  top: 0;
  z-index: 1;
  background: var(--ws-menu-paper, var(--ws-paper));
}
.ws-sheet {
  align-self: var(--ws-page-place, start);
}
.ws-page :is(a, button, summary, h2, h3) {
  scroll-margin-top: 5rem;
}
```

### Another layout for phones

The name is in the middle, and the page starts higher up. The condition is about the width of the wiki, so it counts in a narrow preview as well.

```css
@container ws-area (max-width: 600px) {
  .ws-header {
    align-items: center;
    text-align: center;
  }
  .ws-sheet {
    margin-top: 1rem;
  }
}
```

### A picture in front of headings

Write the name of an image in your wiki in place of star.png.

```css
.ws-page h2::before {
  content: "";
  display: inline-block;
  width: 1em;
  height: 1em;
  margin-right: 0.4em;
  background: url("star.png") center / contain no-repeat;
}
```

### Only boxes without a color of their own

Boxes for which an author chose a color keep it.

```css
.ws-box:not(.ws-tinted) {
  --ws-accent: var(--ws-link);
}
```
