import { useViewport } from '../../hooks/useViewport.js';
import GmDesktop from './GmDesktop.jsx';
import GmMobile from './GmMobile.jsx';
import { useGmGame } from './useGmGame.js';

export default function GmWorkspace({ gameId, user, onLeave }) {
  const { isDesktop, toggleMode } = useViewport();
  const gm = useGmGame({ gameId, user, onLeave });

  const props = {
    game: gm.game,
    user,
    error: gm.error,
    clearError: gm.clearError,
    helpAlerts: gm.helpAlerts,
    unreachable: gm.unreachable,
    traces: gm.traces,
    now: gm.now,
    actions: gm.actions,
    onLeave,
    toggleViewport: toggleMode,
    commsSlot: null,
  };

  return isDesktop ? <GmDesktop {...props} /> : <GmMobile {...props} />;
}
