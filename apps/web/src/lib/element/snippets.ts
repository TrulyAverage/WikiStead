export const FIELD_EXAMPLE = '[name]'

/** Parts to put into the code of an element. They name fields that someone still has to replace with their own. */
export const SNIPPETS: { title: string; about: string; code: string }[] = [
  { title: 'Place for content', about: 'People can write anything here. It stands alone on its line, and only once.', code: '[content]' },
  { title: 'Only if something is filled in', about: 'Shows what is inside if the field is not empty. For a yes or no, if it is yes.', code: ':::show{when="name"}\nHere since [name]\n:::' },
  { title: 'Only for one choice', about: 'Shows what is inside if the field has this value.', code: ':::show{when="side" is="Villain"}\nDo not trust them.\n:::' },
  { title: 'Link', about: 'Leads to what a link field says.', code: '[Read more]([link])' },
  { title: 'Image', about: 'Shows what an image field says.', code: '::image{file="[picture]" alt="[name]"}' },
  { title: 'Box', about: 'A frame with a title.', code: ':::box{title="[title]" color="[color]"}\n[content]\n:::' },
  { title: 'Info box', about: 'Facts at the side of a page.', code: ':::infobox{title="[name]" image="[portrait]"}\n**Born:** [born]\n:::' },
  { title: 'Columns', about: 'Parts next to each other.', code: '::::columns\n:::column\nLeft\n:::\n\n:::column\nRight\n:::\n::::' },
]
