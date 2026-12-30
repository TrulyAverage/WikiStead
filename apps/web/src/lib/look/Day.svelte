<script lang="ts">
  let { date }: { date: Date } = $props()
  const format = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
</script>

<time datetime={date.toISOString()}>{format.format(date)}</time>
