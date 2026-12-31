<script lang="ts">
  import type { Author } from '@wikistead/core'

  /** Someone's name, leading to their profile. This also tells deleted accounts apart. */
  let { author }: { author: Author } = $props()
</script>

<a href="/-/person/{encodeURIComponent(author.username)}">{author.name}</a>
