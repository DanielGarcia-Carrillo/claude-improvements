import { expect, fn, userEvent } from 'storybook/test'

import preview from '../../.storybook/preview'
import { Button } from './Button.tsx'

/**
 * Stories are the component tests: each renders in a real browser under
 * Vitest (`pnpm test`), runs its play function, and fails on any axe
 * violation. Write the interaction here rather than in a separate test file.
 */
const meta = preview.meta({
  component: Button,
  args: { children: 'Save', onClick: fn() },
})

export const Default = meta.story({
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Save' }))
    await expect(args.onClick).toHaveBeenCalledOnce()
  },
})

export const Keyboard = meta.story({
  play: async ({ args, canvas }) => {
    await userEvent.tab()
    await expect(canvas.getByRole('button', { name: 'Save' })).toHaveFocus()
    await userEvent.keyboard('{Enter}')
    await expect(args.onClick).toHaveBeenCalledOnce()
  },
})

export const Disabled = meta.story({
  args: { disabled: true },
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Save' }))
    await expect(args.onClick).not.toHaveBeenCalled()
  },
})
