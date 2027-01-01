# The archive of a wiki

An archive is a ZIP file with everything that belongs to a wiki: its settings, every version of its pages and images, and its log. WikiStead writes one when an owner exports a wiki and can restore a wiki from it. This page is for people who want to read or write archives with tools of their own.

This is version 3 of the format. Version 1 had no themes and no menu, and version 2 had no CSS in themes. WikiStead can still restore both. The version goes up when an older installation could misunderstand an archive. New fields can appear without that, so a tool should skip what it does not know.

## Files

| File | Contents |
|---|---|
| `README.txt` | What the archive is, for whoever opens it |
| `wiki.json` | Name, settings and rules of categories |
| `people.json` | Everyone who is named in the other files |
| `themes.jsonl` | Every theme with its versions |
| `theme-css.jsonl` | The CSS that people wrote for themes |
| `pages.jsonl` | Every page, including deleted ones |
| `history.jsonl` | Every version of every page |
| `images.jsonl` | Every image with its versions |
| `log.jsonl` | What moderators, admins and owners did |
| `pages/` | The current text of each page, to read |
| `images/` | The current version of each image |
| `image-versions/` | Earlier versions, and images that were deleted |

A `.json` file is one JSON value. A `.jsonl` file has one JSON value on each line. All text is UTF-8. Times are in UTC, like `2027-01-31T09:30:00.000Z`.

People, themes, pages and images have numbers that count up from 1. They mean something only inside one archive.

The files in `pages/` are for people to read. A restore ignores them, so a change in them has no effect. Their names can differ from the address of the page, because some addresses are not allowed as file names.

## wiki.json

```json wiki.json
{
  "format": 3,
  "exportedAt": "2027-01-31T09:30:00.000Z",
  "from": "https://harbour.example.org/",
  "name": "Harbour",
  "description": "Everything about the old harbour",
  "settings": {
    "lettering": "sturdy",
    "license": "cc-by-sa-4.0",
    "joinPolicy": "request",
    "approvals": 3,
    "permissions": { "view": "visitor", "create": "member", "edit": "member", "rename": "trusted", "delete": "moderator", "upload": "member", "moderate": "moderator", "manage": "admin" }
  },
  "categories": { "staff": { "view": "moderator" } },
  "categoryThemes": { "tale": 2 },
  "theme": 1,
  "menu": [{ "label": "First steps", "to": "guide:first-steps" }, { "label": "More", "links": [{ "label": "Recent changes", "to": "/-/changes" }] }]
}
```

- `from` is where the wiki was. A restore only shows it.
- `license` is one of `cc-by-sa-4.0`, `cc-by-4.0`, `cc0-1.0` and `all-rights-reserved`.
- `joinPolicy` is `automatic`, `request` or `invitation`.
- `approvals` is how many changes by a new member a moderator has to approve.
- `permissions` names the lowest role that may do each thing: `visitor`, `user` (signed in), `member`, `trusted`, `moderator`, `admin` or `owner`.
- `categories` has the permissions that differ in a category. Everything except `moderate` and `manage` can differ.
- `theme` is the number of the theme of the whole wiki, and `categoryThemes` has those of categories that differ.
- `menu` is null for the menu every wiki starts with. An entry is a link with `to`, or a group with `links`. A menu has at most 60 links. `to` is the address of a page, a path that starts with `/-/`, or an address that starts with `https://`.

## people.json

```json people.json
[{ "person": 1, "name": "mara", "role": "owner" }]
```

The list has everyone who changed something, and everyone with a role above member. `name` is null if the account was deleted. `role` is null if the person is not a member.

## themes.jsonl

```json themes.jsonl
{
  "theme": 1, "name": "Standard", "adminsOnly": false,
  "versions": [{ "number": 1, "by": null, "at": "2027-01-02T09:00:00.000Z", "note": "", "values": { "ink": "#14283c", "menuPlace": "left" } }]
}
```

In the archive, this is a single line.

- There is at least one theme and at most 50. Their names differ in more than upper and lower case.
- `adminsOnly` says whether only admins can choose the theme for a page.
- The last version is the one in use. `by` is null for a theme that came with the wiki.
- `values` has the settings that differ from the look without a theme. They are listed in [settings.ts](../packages/theme/src/settings.ts). Settings for images have the name of an image of the wiki, which can be missing from the archive if the image was deleted.
- `note` is what the person wrote when they published the version, or an empty string. Changes that nobody published are not in the archive.

## theme-css.jsonl

```json theme-css.jsonl
{ "theme": 1, "version": 1, "css": ".ws-box { border-radius: 2rem }" }
```

- There is a line for each version of a theme that has CSS, in the order of themes and versions.
- `css` is what someone wrote, in at most 100,000 bytes. A restore keeps all of it. Rules that themes cannot have stay in the text and reach no page.

## pages.jsonl

```json pages.jsonl
{ "page": 1, "address": "guide:first-steps", "oldAddresses": ["start"], "overrides": { "edit": "trusted" }, "deletedAt": null }
```

- `address` is the category and the name with a colon between them, or only the name.
- `oldAddresses` still lead to the page.
- `overrides` has the permissions that differ for this page.

## history.jsonl

```json history.jsonl
{
  "page": 1, "number": 1, "kind": "create", "address": "start", "by": 1, "approvedBy": null, "at": "2027-01-02T10:00:00.000Z",
  "summary": "First words", "summaryHidden": false, "restoredFrom": null, "deleted": false,
  "content": {
    "title": "First steps", "tags": ["help"], "theme": null, "license": "cc-by-sa-4.0", "hidden": false,
    "document": { "version": 1, "children": [{ "type": "paragraph", "children": [{ "type": "text", "text": "Welcome." }] }] }
  }
}
```

In the archive, this is a single line.

- The versions of a page follow each other, and `number` counts up from 1 without gaps.
- `kind` is `create`, `edit`, `restore`, `rename`, `delete`, `undelete` or `revert`.
- `address` is the address of the page from this version on.
- `approvedBy` is the moderator who let the change through, if it had to wait.
- `restoredFrom` is the number of the version that was brought back.
- `deleted` says whether the page is deleted from this version on.
- `content` is either the page as it was, or `{ "sameAs": 3 }` if it says the same as version 3 of this page.
- `theme` is the number of the theme this page has of its own, or null. It is also null if that theme was removed.
- `hidden` and `summaryHidden` mark what a moderator has hidden from readers.
- `document` is the page in the form in which WikiStead stores it.

## images.jsonl

```json images.jsonl
{
  "image": 1, "name": "old-pier.png", "description": "The old pier at low tide", "page": null, "deletedAt": null,
  "versions": [
    { "number": 1, "kind": "upload", "by": 1, "approvedBy": null, "at": "2027-01-02T10:05:00.000Z", "description": "The old pier at low tide", "deleted": false, "file": "images/old-pier.png" }
  ]
}
```

In the archive, this is a single line.

- `page` is the page the image was uploaded for. The view limits of that page also apply to the image.
- `kind` is `upload`, `replace`, `restore`, `delete`, `undelete` or `revert`.
- `file` is the path of the image in the archive, or `{ "sameAs": 1 }` if this version shows the same image as version 1.
- Images are PNG, JPEG, GIF, WebP or AVIF.

## log.jsonl

```json log.jsonl
{ "at": "2027-01-05T18:00:00.000Z", "action": "role", "by": 1, "target": 2, "page": null, "details": { "from": "member", "to": "trusted" } }
```

- `by` is who did it. It is `"operator"` for someone who runs the website, and null if nobody knows any more.
- `target` is the person it was done to.
- `page` is the page it is about, `"removed"` if that page is gone for good, or null if it is about something else.
- `details` depend on the action. The actions are listed in [log-actions.ts](../packages/core/src/log-actions.ts).

## What is not in an archive

- Email addresses, passwords, network addresses and sessions.
- Changes that wait for approval or were declined.
- Reports, invitations, blocks and requests to join.
- Pages and images that were removed for good.
