// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
export function confirmScanFeedback(ok: boolean, muted = false): void {
  if (!muted && typeof AudioContext !== "undefined") {
    const context = new AudioContext();
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.frequency.value = ok ? 1200 : 320;
    gain.gain.value = 0.04;
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start();
    oscillator.stop(context.currentTime + 0.06);
    if (!ok) {
      const second = context.createOscillator();
      second.frequency.value = 320;
      second.connect(gain);
      second.start(context.currentTime + 0.09);
      second.stop(context.currentTime + 0.15);
    }
  }
  if (ok) navigator.vibrate?.(40);
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
