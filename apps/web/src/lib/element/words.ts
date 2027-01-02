/** On how many pages an element is. */
export const onPages = (pages: number): string => (pages === 0 ? 'Not on any page' : pages === 1 ? 'On 1 page' : `On ${pages} pages`)
