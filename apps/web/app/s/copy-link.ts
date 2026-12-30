/** The clipboard is only there on https and localhost. Where it is not, show the link to copy by hand. */
export async function copyLink(link: string, show: (notice: { message: string }) => void, done: string) {
  try {
    await navigator.clipboard.writeText(link);
    show({ message: done });
  } catch {
    prompt('Copy this link', link);
  }
}
