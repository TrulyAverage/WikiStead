<script lang="ts">
  import { page } from '$app/state'

  /** Turns themes off and on again for one person. */
  let { plain }: { plain: boolean } = $props()
</script>

<form method="post" action="/-/plain">
  <input type="hidden" name="next" value={page.url.pathname + page.url.search}>
  <input type="hidden" name="plain" value={plain ? '' : '1'}>
  <button class="button link">{plain ? 'Show its theme' : 'Show without its theme'}</button>
</form>
