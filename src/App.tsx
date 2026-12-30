import { PairingWorkspace } from './components/PairingWorkspace';
import { DEFAULT_BOT_CONFIG } from './utils/constants';

export default function App() {
  return (
    <div className="pair-atmosphere flex min-h-screen items-center justify-center p-4 sm:p-6 text-slate-100">
      <PairingWorkspace botName={DEFAULT_BOT_CONFIG.botName} />
    </div>
  );
}
