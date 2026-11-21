import type { StartupState } from './app/Startup'

import { App } from './app/App'
import { toLocalDate } from './domain/daily-entry'
import { dailyEntryRepository } from './persistence/daily-entry-repository'
import { stickerRepository } from './persistence/sticker-repository'
import { createAppStore } from './state/app-store'
import { AppStoreProvider } from './state/app-store-context'
import './styles.css'
import './sticker-workbench.css'
import './feature-spaces.css'
import './ui/theme.css'

const appStore = createAppStore(dailyEntryRepository, toLocalDate(), stickerRepository)

export function Application({ startup }: { startup: StartupState }) {
  return (
    <AppStoreProvider store={appStore}>
      <App startup={startup} />
    </AppStoreProvider>
  )
}
