import '@fontsource/marcellus/400.css'
import '@fontsource-variable/figtree/wght.css'
import { Component, StrictMode, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { installWorker } from './data/device'
import './styles.css'

/** If a screen breaks, say so and offer a fresh start. Everything entered is already saved by then. */
class Net extends Component<{ children: ReactNode }, { broke: boolean }> {
  state = { broke: false }
  static getDerivedStateFromError = () => ({ broke: true })
  render() {
    if (!this.state.broke) return this.props.children
    return <section className="gate"><div className="panel"><h1>That didn’t work</h1><p>Something broke on this screen. What you entered is saved.</p><button className="btn gold" onClick={() => location.replace('/')}>Open Empire again</button></div></section>
  }
}

createRoot(document.getElementById('root')!).render(<StrictMode><Net><App /></Net></StrictMode>)
installWorker()
