import '../src/index.css'
import addonA11y from '@storybook/addon-a11y'
import { definePreview } from '@storybook/react-vite'

import { axeDisabledRules, axeTags } from '../tests/axe.ts'

export default definePreview({
  parameters: {
    a11y: {
      // Any violation fails the story's test, in the UI and under Vitest.
      test: 'error',
      // The same rules as the Playwright pages; see tests/axe.ts for why.
      options: {
        runOnly: { type: 'tag', values: axeTags },
        rules: Object.fromEntries(axeDisabledRules.map((id) => [id, { enabled: false }])),
      },
    },
  },
  addons: [addonA11y()],
})
