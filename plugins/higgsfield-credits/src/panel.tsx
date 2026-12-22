import {
  atom, Badge, Box, Button, Callout, EmptyState, Heading, Image, KeyValue, Link, plugin, Progress, read, RelativeTime,
  Row, set, Spinner, Stack, Text, type PanelContext
} from 'orca'
import { formatCredits, percentLeft } from './balance'
import type { View } from './protocol'

const view = atom<View | null>(null)
const busy = atom(false)

async function refresh(): Promise<void> {
  set(busy, true)
  try {
    set(view, await plugin.request('credits.refresh'))
  } finally {
    set(busy, false)
  }
}

export function setup(ctx: PanelContext): void {
  ctx.subscriptions.push(plugin.on('view.changed', (next) => set(view, next)))
  ctx.subscriptions.push(plugin.on('panel.ping', () => void plugin.request('panel.pong')))
  void plugin.request('view.get').then((now) => set(view, now))
}

function Credits({ reading }: { reading: NonNullable<View['reading']> }) {
  const percent = percentLeft(reading)
  return (
    <Stack gap="md">
      <Box border radius="md" padding="md" gap="sm">
        <Row justify="between" align="end">
          <Heading level={1}>{formatCredits(reading.credits)}</Heading>
          <Text muted size="xs">credits left</Text>
        </Row>
        <Progress label="Credits left since your last top-up" labelHidden value={percent} />
        <Text muted size="xs">{`${percent}% of ${formatCredits(reading.peak)}`}</Text>
      </Box>
      <KeyValue
        items={[
          { label: 'Used since last top-up', value: formatCredits(reading.peak - reading.credits) },
          { label: 'Most seen since then', value: formatCredits(reading.peak) }
        ]}
      />
    </Stack>
  )
}

export default function Panel() {
  const now = read(view)
  if (!now) return <Spinner label="Loading" />
  const { status, reading, error } = now
  return (
    <Stack gap="md">
      <Row gap="sm">
        <Image src="images/icon.png" alt="" size="xs" rounded />
        <Heading>Higgsfield</Heading>
        {status === 'signed-in' && reading?.plan ? <Badge>{reading.plan}</Badge> : null}
      </Row>
      {error ? <Callout tone="warning" title={error} /> : null}
      {status === 'signed-in' ? (
        <Stack gap="md">
          {reading ? <Credits reading={reading} /> : null}
          <Row justify="between">
            <Text muted size="xs">{reading ? 'Updated ' : 'Not read yet'}{reading ? <RelativeTime at={reading.at} /> : null}</Text>
            <Button size="sm" variant="outline" icon="refresh" disabled={read(busy)} onPress={refresh}>
              {read(busy) ? 'Refreshing' : 'Refresh'}
            </Button>
          </Row>
          <Row justify="between">
            <Link href="https://higgsfield.ai">Open Higgsfield</Link>
            <Button size="sm" variant="ghost" onPress={() => plugin.request('account.signOut')}>Sign out</Button>
          </Row>
        </Stack>
      ) : (
        <EmptyState
          title={status === 'signing-in' ? 'Finish in your browser' : 'Sign in to see your credits'}
          description={status === 'signing-in' ? 'Your credits appear here once you are signed in.' : 'Higgsfield opens in your browser. No API key is needed.'}
        >
          <Button onPress={() => plugin.request('account.signIn')}>{status === 'signing-in' ? 'Start over' : 'Sign in'}</Button>
        </EmptyState>
      )}
    </Stack>
  )
}
