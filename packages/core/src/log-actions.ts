/** Everything that is written to the log of a wiki or of the installation, and where the filter puts it. */
export const LOG_ACTIONS = {
  role: 'people', removed: 'people', left: 'people', invited: 'people', 'invitation-cancelled': 'people', 'invitation-accepted': 'people', 'request-accepted': 'people', 'request-declined': 'people', 'author-forgotten': 'people',
  'hide-revision': 'pages', 'remove-page': 'pages', 'page-access': 'pages', 'category-access': 'pages', 'old-address-removed': 'pages',
  settings: 'settings', 'wiki-suspended': 'settings', 'wiki-resumed': 'settings', 'wiki-deleted': 'settings', 'wiki-kept': 'settings', restored: 'settings', 'css-off': 'settings', 'css-on': 'settings',
  'theme-added': 'settings', 'theme-changed': 'settings', 'theme-published': 'settings', 'theme-removed': 'settings', 'theme-chosen': 'settings', menu: 'settings',
  'element-added': 'settings', 'element-published': 'settings', 'element-renamed': 'settings', 'element-removed': 'settings', 'element-restored': 'settings',
  approved: 'moderation', declined: 'moderation', 'declined-all': 'moderation', reverted: 'moderation', 'revert-undone': 'moderation', blocked: 'moderation', unblocked: 'moderation', 'reports-settled': 'moderation',
  'wiki-approved': 'operator', 'wiki-declined': 'operator', 'wiki-removed': 'operator', 'export-refused': 'operator', 'export-allowed': 'operator', 'account-suspended': 'operator', 'account-resumed': 'operator',
} as const

export type LogAction = keyof typeof LOG_ACTIONS
export const LOG_GROUPS = ['people', 'pages', 'settings', 'moderation'] as const
export type LogGroup = typeof LOG_GROUPS[number]
