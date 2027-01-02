# Own elements

Admins can make elements for their wiki, such as a character card, a spoiler warning or links between chapters. People add them to pages like a box or a table and fill in their fields. When an element changes, every page with it changes too.

The elements of a wiki are under **Settings**, **Elements**. The quickest way to a new one is to start from an example and change it. Everything you write is a draft until you choose **Publish**, and every published version can be brought back.

## Fields

A field is something people fill in. It has a name that they see, such as First seen in, and a name in code, such as first-seen. What they can fill in depends on its kind.

| Kind | What people fill in |
|---|---|
| Text | One line of plain text |
| Number | A number such as 12, -3 or 4.5 |
| Choice | One of up to 50 options that you list |
| Color | A color from the list, such as `teal`, or one like `#7a3b00` |
| Size | A length such as `300px` or `50%` |
| Yes or no | A switch |
| Image | An image of the wiki |
| Link | The name of a page, or an address |

A start value counts until someone fills in something else. If a field must be filled in, people get a hint when they leave it empty, but can still save the page. They also get a hint for a value that does not fit, such as a word in a number field. The element then shows the start value.

Changing the name in code of a field is like removing it and adding another one. Pages keep what people filled in, but no longer show it until a field has the old name again.

## Code

The code of an element is the same as the code of a page, with three additions.

### A field in brackets

`[first-seen]` becomes what people filled in. This works in text, in the address of a link and in the settings of other elements. A setting such as a color, a width or an image takes a field of the same kind, and must consist of nothing else: `color="[color]"`.

What people fill in is always plain text. Nobody can put code, links or other elements into a field.

A yes or no becomes Yes or No in text. A link whose field is empty becomes plain text, and an image whose field is empty is left out. Names in brackets that are not fields stay as they are, and so does everything in a block of code.

### A place for content

`[content]` alone in its paragraph is where people write freely, with lists, images and other elements. It can be there once. Without it, the element has only its fields.

### Parts that are not always there

`:::show{when="first-seen"}` shows what is inside it only if the field has something in it. For a yes or no, it has to be yes. With `is`, the field must have exactly this value: `:::show{when="side" is="Villain"}`.

### Elements inside each other

The code can use other elements of the wiki, five levels deep. An element cannot contain itself.

## CSS

The CSS of an element counts for this element only. It follows [the rules for themes](theme-css.md), with the same names and the same limits on what it can load, and these differences:

- `.ws-own` is the element itself. Other names, such as `.ws-infobox` or `p`, mean what is inside it.
- What people write into the content is inside the element as well, so a rule for `p` also counts there.
- The theme wins where both say something about the same thing. In a theme, each element has a class with its name, such as `.ws-own-character-card`.
- Names of `@keyframes` are shared by everything on a page. Start them with the name of your element, so that two elements do not use the same one.

Readers who turn off the look of a wiki also turn off the CSS of its elements.

## On a page

In the visual editor, elements of the wiki are at the end of **Add**, and in the list that opens with `/`. Their fields are beside the page. In code, an element has three colons in front, its fields in braces and its content below:

```markdown
:::character-card{name="Mara Lind" side="Villain"}
Keeper of the light.
:::
```

If something inside also starts with three colons, give the one around it four.

The name in code can be changed. Pages with the old name keep working, and so does CSS that uses it.

A deleted element can be brought back for 30 days. Pages that had it still have what people filled in, and show it in a plain box.

## Examples

Each of them can be made from **Nothing** by adding the fields and copying the code and the CSS.

### State of a page

A line at the top that says how far a page is. Each choice has a text of its own.

| Field | Name in code | Kind | Start value |
|---|---|---|---|
| State | `state` | Choice: Started, Needs sources, Finished | Started |
| Since | `since` | Text | |

Code:

```markdown
:::show{when="state" is="Started"}
**This page has only been started.** You can help by adding to it.
:::

:::show{when="state" is="Needs sources"}
**This page needs sources.** Please add where its facts come from.
:::

:::show{when="state" is="Finished"}
**This page is finished.** Discuss larger changes first.
:::

:::show{when="since"}
Since [since]
:::
```

CSS:

```css
.ws-own {
  padding: 0.75rem 1rem;
  border-left: 6px solid var(--ws-color-orange, #c2620f);
}
.ws-own p {
  margin: 0;
}
```

On a page:

```markdown
:::page-state{state="Needs sources" since="May"}
:::
```

What people see:

```markdown
**This page needs sources.** Please add where its facts come from.

Since May
```

### Recipe

An image beside the facts, and a place for the steps.

| Field | Name in code | Kind | Start value |
|---|---|---|---|
| Dish | `dish` | Text | |
| Picture | `picture` | Image | |
| Minutes | `minutes` | Number | 30 |
| Vegetarian | `vegetarian` | Yes or no | No |
| Color | `color` | Color | green |

Code:

```markdown
::::infobox{title="[dish]" image="[picture]" color="[color]"}
**Time:** [minutes] minutes

:::show{when="vegetarian"}
Vegetarian
:::
::::

[content]
```

CSS:

```css
.ws-own ol > li::marker {
  font-weight: bold;
}
```

On a page:

```markdown
:::recipe{dish="Pea soup" minutes="45" vegetarian}
1. Soak the peas.
2. Boil them.
:::
```

What people see:

```markdown
:::infobox{title="Pea soup" color="green"}
**Time:** 45 minutes

Vegetarian
:::

1. Soak the peas.
2. Boil them.
```

### Spoiler

A part that stays closed until someone opens it. The label says what it gives away.

| Field | Name in code | Kind | Start value |
|---|---|---|---|
| Spoils | `spoils` | Text | the story |

Code:

```markdown
:::collapsible{title="This spoils [spoils]"}
[content]
:::
```

On a page:

```markdown
:::spoiler{spoils="the second book"}
Mara sinks the ship.
:::
```

What people see:

```markdown
:::collapsible{title="This spoils the second book"}
Mara sinks the ship.
:::
```

## Limits

| What | How much |
|---|---|
| Elements of a wiki | 200, counting those deleted in the last 30 days |
| Fields of an element | 30 |
| Options of a choice | 50 |
| What people fill in for a field | 2,000 characters |
| Code of an element | 100,000 characters |
| CSS of an element | 20,000 characters |
| Elements inside each other | 5 levels |

If filling in the elements makes a page too large, the rest of them show a note in their place.
