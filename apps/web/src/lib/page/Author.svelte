<script lang="ts">
  import type { Author } from '@wikistead/core'

  /** Someone's name, leading to what else they changed. This also tells deleted accounts apart. */
  let { author }: { author: Author } = $props()
</script>

<a href="/-/changes?person={encodeURIComponent(author.username)}">{author.name}</a>
