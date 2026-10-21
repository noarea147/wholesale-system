/** The browser tab's title from a client page (React 19 hoists <title> into <head>). Screen readers announce it on navigation. */
export function PageTitle({ title }: { title: string }) {
  return <title>{title}</title>;
}
