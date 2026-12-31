<script lang="ts">
  let { date, timeOnly = false }: { date: Date; timeOnly?: boolean } = $props()
  const time = { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' } as const
  const format = $derived(new Intl.DateTimeFormat('en-GB', timeOnly ? time : { day: 'numeric', month: 'long', year: 'numeric', ...time }))
</script>

<time datetime={date.toISOString()}>{format.format(date)}</time>
