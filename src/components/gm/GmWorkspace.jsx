import { useRtcStar } from '../../hooks/useRtcStar.js';
import { useViewport } from '../../hooks/useViewport.js';
import GmCommsPanel from './GmCommsPanel.jsx';
import GmDesktop from './GmDesktop.jsx';
import GmMobile from './GmMobile.jsx';
import { useGmGame } from './useGmGame.js';

export default function GmWorkspace({ gameId, user, onLeave }) {
  const { isDesktop, toggleMode } = useViewport();
  const gm = useGmGame({ gameId, user, onLeave });
  const rtc = useRtcStar({
    socket: gm.socket,
    gameId,
    userId: user.id,
    gmUserId: user.id,
    isGm: true,
  });

  const props = {
    game: gm.game,
    user,
    socketReady: gm.socketReady,
    error: gm.error,
    clearError: gm.clearError,
    helpAlerts: gm.helpAlerts,
    unreachable: gm.unreachable,
    traces: gm.traces,
    tracesStatus: gm.tracesStatus,
    retryTraces: gm.retryTraces,
    now: gm.now,
    gmPos: gm.gmPos,
    actions: gm.actions,
    onLeave,
    toggleViewport: toggleMode,
    commsSlot: <GmCommsPanel rtc={rtc} players={gm.game?.players || []} />,
  };

  return isDesktop ? <GmDesktop {...props} /> : <GmMobile {...props} />;
}
