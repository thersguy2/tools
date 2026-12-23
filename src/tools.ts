export type Tool = {
  name: string
  summary: string
  /** './my-tool/' for a page here, or a full https:// address for a tool that lives elsewhere. */
  href: string
  /** Left off the homepage until it is opened once with #mine. Tidiness, not security: this file is public. */
  hidden?: boolean
}

export const tools: Tool[] = [
  { name: 'Action bar builder', summary: 'Fill a 14-slot action bar with your own ability icons and export it as a sharp, transparent PNG.', href: './action-bar-builder/' },
  { name: 'Voiceover trimmer', summary: 'Trim the gaps and drop the retakes from a voiceover, then export a WAV or an Audition session.', href: './voiceover-trimmer/', hidden: true },
  { name: 'The RS Planner', summary: 'Private daily planner application', href: 'https://claude.ai/artifact/QTABFdNomtvkDbiJJ8ktL4', hidden: true },
]
