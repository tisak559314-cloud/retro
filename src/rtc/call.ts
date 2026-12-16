// Голосовой звонок: общий канал или канал комнаты. Каждый с каждым (mesh) — для групп до ~10 человек.
import type { Socket } from 'socket.io-client';
import { createStore } from '../state/createStore.ts';
import { board, getSocket, me } from '../state/board.ts';
import { toast } from '../state/ui.ts';

interface Peer {
  socketId: string;
  userId: string;
  pc: RTCPeerConnection;
  audio: HTMLAudioElement;
  initiator: boolean;
  pendingIce: RTCIceCandidateInit[];
}

export const call = createStore({
  joined: false,
  joining: false,
  channel: null as string | null,
  micOn: true,
  /** Микрофона нет или доступ запрещён — человек только слушает. */
  listenOnly: false,
  speaking: {} as Record<string, boolean>,
  peerCount: 0,
});

let localStream: MediaStream | null = null;
const peers = new Map<string, Peer>();
let iceServers: RTCIceServer[] = [{ urls: 'stun:stun.l.google.com:19302' }];
let configLoaded = false;
let audioCtx: AudioContext | null = null;
/** Индикаторы речи по соединению (socketId или 'self') — у одного человека их может быть несколько. */
const analysers = new Map<string, { an: AnalyserNode; userId: string }>();
/** Растёт при выходе из звонка: запоздавший ответ сервера на старый вход не создаёт соединений. */
let gen = 0;
let meterTimer = 0;
let boundSocket: Socket | null = null;

async function loadConfig() {
  if (configLoaded) return;
  try {
    const res = await fetch('/api/config');
    const cfg = await res.json();
    if (Array.isArray(cfg.iceServers)) iceServers = cfg.iceServers;
    configLoaded = true;
  } catch {
    /* остаётся STUN по умолчанию */
  }
}

function desiredChannel(): string {
  return me()?.roomId || 'main';
}

function bindSocket() {
  const s = getSocket();
  if (!s || boundSocket === s) return;
  boundSocket = s;
  s.on('rtc:signal', onSignal);
  s.on('rtc:peer-left', ({ socketId }: { socketId: string }) => closePeer(socketId));
  s.on('connect', () => {
    // После разрыва сервер не помнит звонок — входим заново, когда доска снова подключена.
    if (!call.get().joined) return;
    for (const id of [...peers.keys()]) closePeer(id);
    call.set({ channel: null });
    const wait = () => {
      if (!call.get().joined) return;
      if (board.get().status === 'ready') void enterChannel(desiredChannel());
      else setTimeout(wait, 300);
    };
    setTimeout(wait, 300);
  });
}

/** Safari на iPhone запускает звук только по нажатию: создаём и будим AudioContext в жесте. */
function wakeAudio() {
  try {
    audioCtx ||= new AudioContext();
    if (audioCtx.state !== 'suspended') return;
    void audioCtx.resume();
    const again = () => {
      if (audioCtx && audioCtx.state === 'suspended') void audioCtx.resume();
      window.removeEventListener('pointerdown', again);
    };
    window.addEventListener('pointerdown', again);
  } catch {
    /* индикатор речи — необязательная часть */
  }
}

function trackMeter(key: string, userId: string, stream: MediaStream) {
  try {
    wakeAudio();
    if (!audioCtx) return;
    const src = audioCtx.createMediaStreamSource(stream);
    const an = audioCtx.createAnalyser();
    an.fftSize = 512;
    src.connect(an);
    analysers.set(key, { an, userId });
    if (!meterTimer) meterTimer = window.setInterval(measure, 160);
  } catch {
    /* индикатор речи — необязательная часть */
  }
}

const buf = new Uint8Array(512);
function measure() {
  const next: Record<string, boolean> = {};
  for (const { an, userId } of analysers.values()) {
    an.getByteTimeDomainData(buf);
    let sum = 0;
    for (let i = 0; i < buf.length; i++) {
      const v = (buf[i] - 128) / 128;
      sum += v * v;
    }
    if (Math.sqrt(sum / buf.length) > 0.035) next[userId] = true;
  }
  const myId = board.get().myId;
  if (myId && !call.get().micOn) delete next[myId];
  const prev = call.get().speaking;
  const changed = Object.keys(next).length !== Object.keys(prev).length || Object.keys(next).some((k) => !prev[k]);
  if (changed) call.set({ speaking: next });
}

function createPeer(socketId: string, userId: string, initiator: boolean): Peer {
  const pc = new RTCPeerConnection({ iceServers });
  const audio = new Audio();
  audio.autoplay = true;
  const peer: Peer = { socketId, userId, pc, audio, initiator, pendingIce: [] };
  if (localStream) for (const t of localStream.getTracks()) pc.addTrack(t, localStream);
  // Без микрофона всё равно принимаем звук остальных.
  else pc.addTransceiver('audio', { direction: 'recvonly' });
  pc.onicecandidate = (e) => {
    if (e.candidate) getSocket()?.emit('rtc:signal', { to: socketId, data: { candidate: e.candidate.toJSON() } });
  };
  pc.ontrack = (e) => {
    const stream = e.streams[0] || new MediaStream([e.track]);
    audio.srcObject = stream;
    void audio.play().catch(() => {
      toast('Нажмите в любом месте страницы, чтобы включить звук собеседников');
      const resume = () => {
        void audio.play().catch(() => {});
        window.removeEventListener('pointerdown', resume);
      };
      window.addEventListener('pointerdown', resume);
    });
    trackMeter(socketId, userId, stream);
  };
  pc.onconnectionstatechange = () => {
    // Повторная попытка — только со стороны того, кто звонил, чтобы не было встречных предложений.
    if (pc.connectionState === 'failed' && peer.initiator) {
      pc.restartIce();
      void makeOffer(peer, true);
    }
  };
  peers.set(socketId, peer);
  call.set({ peerCount: peers.size });
  return peer;
}

async function makeOffer(peer: Peer, iceRestart = false) {
  try {
    const offer = await peer.pc.createOffer({ iceRestart });
    await peer.pc.setLocalDescription(offer);
    getSocket()?.emit('rtc:signal', { to: peer.socketId, data: { sdp: peer.pc.localDescription } });
  } catch (err) {
    console.warn('[rtc] offer', err);
  }
}

type Signal = { sdp?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit };

async function onSignal({ from, userId, data }: { from: string; userId: string; data: Signal }) {
  if (!call.get().joined || !data) return;
  let peer = peers.get(from);
  try {
    if (data.sdp) {
      if (data.sdp.type === 'offer') {
        if (!peer) peer = createPeer(from, userId, false);
        await peer.pc.setRemoteDescription(data.sdp);
        const answer = await peer.pc.createAnswer();
        await peer.pc.setLocalDescription(answer);
        getSocket()?.emit('rtc:signal', { to: from, data: { sdp: peer.pc.localDescription } });
      } else if (peer) {
        await peer.pc.setRemoteDescription(data.sdp);
      }
      if (peer) {
        for (const c of peer.pendingIce) await peer.pc.addIceCandidate(c).catch(() => {});
        peer.pendingIce = [];
      }
    } else if (data.candidate && peer) {
      if (peer.pc.remoteDescription) await peer.pc.addIceCandidate(data.candidate).catch(() => {});
      else peer.pendingIce.push(data.candidate);
    }
  } catch (err) {
    console.warn('[rtc] signal', err);
  }
}

function closePeer(socketId: string) {
  const p = peers.get(socketId);
  if (!p) return;
  try {
    p.pc.close();
  } catch {
    /* уже закрыт */
  }
  p.audio.srcObject = null;
  analysers.delete(socketId);
  peers.delete(socketId);
  call.set({ peerCount: peers.size });
}

let entering: Promise<void> | null = null;

async function enterChannel(channel: string): Promise<void> {
  if (entering) await entering;
  entering = doEnter(channel);
  try {
    await entering;
  } finally {
    entering = null;
  }
}

async function doEnter(channel: string, attempt = 0): Promise<void> {
  const s = getSocket();
  if (!s || !call.get().joined) return;
  const my = gen;
  const res = await new Promise<{ ok: boolean; error?: string; data?: { peers: { socketId: string; userId: string }[] } }>((resolve) => {
    s.timeout(8000).emit('rtc:join', { channel }, (err: Error | null, r: any) => resolve(err ? { ok: false, error: 'Сервер не ответил' } : r));
  });
  // Пока ждали ответа, человек вышел из звука — ничего не создаём.
  if (my !== gen || !call.get().joined) return;
  if (!res.ok) {
    // Комната могла поменяться, пока шёл запрос: пробуем актуальную.
    const want = desiredChannel();
    if (want !== channel && attempt < 3) return doEnter(want, attempt + 1);
    toast(res.error || 'Не удалось подключиться к звонку', 'error');
    return;
  }
  call.set({ channel });
  for (const p of res.data?.peers || []) {
    if (my !== gen || !call.get().joined) return;
    if (peers.has(p.socketId)) continue;
    await makeOffer(createPeer(p.socketId, p.userId, true));
  }
  getSocket()?.emit('rtc:mic', { on: call.get().micOn });
}

export async function joinCall() {
  if (call.get().joined || call.get().joining) return;
  wakeAudio();
  if (!navigator.mediaDevices?.getUserMedia) {
    toast('Браузер не даёт доступ к микрофону. Откройте доску по https или на localhost.', 'error', 6000);
    return;
  }
  call.set({ joining: true });
  bindSocket();
  await loadConfig();
  try {
    localStream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      video: false,
    });
  } catch (err) {
    // Без микрофона не выгоняем из звонка: человек слышит остальных.
    localStream = null;
    const name = (err as DOMException)?.name;
    toast(
      name === 'NotAllowedError'
        ? 'Нет доступа к микрофону — вы только слушаете. Разрешите микрофон в настройках браузера, чтобы говорить.'
        : name === 'NotFoundError'
          ? 'Микрофон не найден — вы только слушаете'
          : 'Не удалось включить микрофон — вы только слушаете',
      'error',
      7000,
    );
  }
  const myId = board.get().myId;
  if (localStream) {
    if (myId) trackMeter('self', myId, localStream);
    for (const t of localStream.getAudioTracks()) t.enabled = call.get().micOn;
  }
  for (const id of [...peers.keys()]) closePeer(id);
  call.set({ joined: true, joining: false, listenOnly: !localStream, micOn: localStream ? call.get().micOn : false });
  await enterChannel(desiredChannel());
}

export function leaveCall() {
  gen++;
  for (const id of [...peers.keys()]) closePeer(id);
  if (localStream) for (const t of localStream.getTracks()) t.stop();
  localStream = null;
  analysers.clear();
  if (meterTimer) clearInterval(meterTimer);
  meterTimer = 0;
  if (call.get().joined) getSocket()?.emit('rtc:leave');
  call.set({ joined: false, joining: false, listenOnly: false, micOn: true, channel: null, speaking: {}, peerCount: 0 });
}

export function setMic(on: boolean) {
  if (on && call.get().joined && !localStream) {
    toast('Микрофон недоступен — выйдите из звука и войдите снова, разрешив доступ', 'error', 6000);
    return;
  }
  call.set({ micOn: on });
  if (localStream) for (const t of localStream.getAudioTracks()) t.enabled = on;
  if (call.get().joined) getSocket()?.emit('rtc:mic', { on });
}

/** Человек перешёл в другую комнату — звонок переезжает вместе с ним. */
export async function syncChannel() {
  if (!call.get().joined || call.get().joining) return;
  const want = desiredChannel();
  if (call.get().channel === want) return;
  for (const id of [...peers.keys()]) closePeer(id);
  await enterChannel(want);
}

/** Для диагностики: состояние соединений со всеми собеседниками. */
export function peerStates() {
  return [...peers.values()].map((p) => ({ userId: p.userId, state: p.pc.connectionState, ice: p.pc.iceConnectionState }));
}
