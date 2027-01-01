<script lang="ts">
  import type { Author } from '@wikistead/core'

  /** Someone's name, leading to their profile. This also tells apart deleted accounts, and people who came with an archive. */
  let { author }: { author: Author } = $props()
</script>

<a href="/-/person/{encodeURIComponent(author.username)}"><bdi>{author.name}</bdi></a>{#if author.imported}{' '}<span class="faint">(imported)</span>{/if}
