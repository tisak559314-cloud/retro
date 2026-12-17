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
/** Индикатор своей речи — по микрофону. Чужую речь меряем по статистике соединения, без обработки звука. */
const analysers = new Map<string, { an: AnalyserNode; userId: string }>();
/** Кто из собеседников сейчас говорит — по уровню входящего звука. */
const remoteSpeaking = new Map<string, boolean>();

// Качество голоса: Opus до 64 кбит/с, моно, с исправлением потерь; тишину не вырезаем,
// чтобы не съедались начала слов.
const VOICE_BPS = 64000;
// Запас приёмного буфера: сглаживает скачки Wi‑Fi, чтобы слова не рвались на куски.
const JITTER_TARGET_MS = 60;

/**
 * Каждый шлёт свой голос каждому собеседнику отдельно, поэтому с ростом звонка битрейт снижаем,
 * чтобы не забить канал на отправку (иначе обрывы вернутся).
 */
function voiceBps(): number {
  const n = peers.size;
  return n <= 1 ? 64000 : n <= 3 ? 40000 : 24000;
}

// Chrome считает в пределе отправки и заголовки пакетов (~29 кбит/с при 50 пакетах в секунду):
// без этого запаса голос сжимался бы почти втрое.
const PACKET_OVERHEAD_BPS = 29000;

function retuneAll() {
  for (const p of peers.values()) if (p.pc.connectionState === 'connected') void tuneSender(p.pc);
}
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
    ensureMeter();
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
  for (const p of peers.values()) if (remoteSpeaking.get(p.socketId)) next[p.userId] = true;
  const myId = board.get().myId;
  if (myId && !call.get().micOn) delete next[myId];
  const prev = call.get().speaking;
  const changed = Object.keys(next).length !== Object.keys(prev).length || Object.keys(next).some((k) => !prev[k]);
  if (changed) call.set({ speaking: next });
}

/** Уровень речи собеседников — из статистики входящего звука (работает и в Safari). */
const lastEnergy = new Map<string, { e: number; d: number }>();
let remoteBusy = false;
async function measureRemote() {
  if (remoteBusy) return;
  remoteBusy = true;
  try {
    await Promise.all([...peers.values()].map(measurePeer));
  } finally {
    remoteBusy = false;
  }
}

async function measurePeer(p: Peer) {
  try {
    const rcv = p.pc.getReceivers().find((x) => x.track?.kind === 'audio');
    if (!rcv) return;
    const r = await rcv.getStats();
    // Пока ждали, собеседник мог уйти — старые данные не записываем.
    if (peers.get(p.socketId) !== p) return;
    let level: number | null = null;
    r.forEach((st) => {
      if (st.type !== 'inbound-rtp' || st.kind !== 'audio') return;
      if (typeof st.totalAudioEnergy === 'number' && typeof st.totalSamplesDuration === 'number') {
        const prev = lastEnergy.get(p.socketId);
        lastEnergy.set(p.socketId, { e: st.totalAudioEnergy, d: st.totalSamplesDuration });
        if (prev && st.totalSamplesDuration > prev.d) {
          level = Math.sqrt((st.totalAudioEnergy - prev.e) / (st.totalSamplesDuration - prev.d));
        }
      } else if (typeof st.audioLevel === 'number') {
        level = st.audioLevel;
      }
    });
    remoteSpeaking.set(p.socketId, level !== null && level > 0.03);
  } catch {
    /* соединение закрылось */
  }
}

function ensureMeter() {
  if (!meterTimer) {
    meterTimer = window.setInterval(() => {
      measure();
      void measureRemote();
    }, 200);
  }
}

/** Просим собеседника слать нам Opus в высоком качестве с исправлением потерь (параметры в его описании соединения). */
function tuneOpus(sdp: string): string {
  const m = sdp.match(/a=rtpmap:(\d+) opus\/48000/i);
  if (!m) return sdp;
  const pt = m[1];
  const want: Record<string, string> = {
    useinbandfec: '1',
    usedtx: '0',
    stereo: '0',
    'sprop-stereo': '0',
    maxaveragebitrate: String(VOICE_BPS),
    maxplaybackrate: '48000',
  };
  const line = new RegExp(`^a=fmtp:${pt} (.*)$`, 'm');
  if (!line.test(sdp)) {
    const params = Object.entries(want)
      .map(([k, v]) => `${k}=${v}`)
      .join(';');
    return sdp.replace(new RegExp(`^(a=rtpmap:${pt} opus/48000.*)$`, 'mi'), `$1\r\na=fmtp:${pt} ${params}`);
  }
  return sdp.replace(line, (_all, params: string) => {
    const map = new Map<string, string>();
    for (const kv of params.split(';')) {
      const [k, v] = kv.split('=');
      if (k?.trim()) map.set(k.trim(), (v ?? '').trim());
    }
    for (const [k, v] of Object.entries(want)) map.set(k, v);
    return `a=fmtp:${pt} ${[...map].map(([k, v]) => `${k}=${v}`).join(';')}`;
  });
}

function remoteDesc(d: RTCSessionDescriptionInit): RTCSessionDescriptionInit {
  return d.sdp ? { type: d.type, sdp: tuneOpus(d.sdp) } : d;
}

/**
 * RED — каждый пакет несёт и предыдущий кусок звука: потерянный пакет восстанавливается без дыры.
 * Так делает Google Meet. Где браузер RED не знает, остаётся обычный Opus.
 */
function preferRed(pc: RTCPeerConnection) {
  try {
    const caps = RTCRtpReceiver.getCapabilities?.('audio');
    if (!caps) return;
    const isRed = (c: RTCRtpCodec) => c.mimeType.toLowerCase() === 'audio/red';
    const isOpus = (c: RTCRtpCodec) => c.mimeType.toLowerCase() === 'audio/opus';
    const red = caps.codecs.filter(isRed);
    const opus = caps.codecs.filter(isOpus);
    if (!red.length || !opus.length) return;
    const order = [...red, ...opus, ...caps.codecs.filter((c) => !isRed(c) && !isOpus(c))];
    for (const t of pc.getTransceivers()) {
      if (t.receiver.track?.kind === 'audio' && typeof t.setCodecPreferences === 'function') t.setCodecPreferences(order);
    }
  } catch {
    /* не поддерживается — работает обычный Opus */
  }
}

/** Голосу — высокий приоритет в сети и полный битрейт. */
async function tuneSender(pc: RTCPeerConnection) {
  for (const sender of pc.getSenders()) {
    if (sender.track?.kind !== 'audio') continue;
    try {
      const params = sender.getParameters();
      if (!params.encodings?.length) continue;
      const enc = params.encodings[0] as RTCRtpEncodingParameters & { priority?: string; networkPriority?: string };
      enc.maxBitrate = voiceBps() + PACKET_OVERHEAD_BPS;
      enc.priority = 'high';
      enc.networkPriority = 'high';
      await sender.setParameters(params);
    } catch {
      /* браузер не дал поменять — остаются настройки по умолчанию */
    }
  }
}

function createPeer(socketId: string, userId: string, initiator: boolean): Peer {
  const pc = new RTCPeerConnection({ iceServers });
  const audio = new Audio();
  audio.autoplay = true;
  audio.setAttribute('playsinline', '');
  const peer: Peer = { socketId, userId, pc, audio, initiator, pendingIce: [] };
  if (localStream) for (const t of localStream.getTracks()) pc.addTrack(t, localStream);
  // Без микрофона всё равно принимаем звук остальных.
  else pc.addTransceiver('audio', { direction: 'recvonly' });
  pc.onicecandidate = (e) => {
    if (e.candidate) getSocket()?.emit('rtc:signal', { to: socketId, data: { candidate: e.candidate.toJSON() } });
  };
  pc.ontrack = (e) => {
    // Небольшой запас буфера: скачки сети не превращаются в обрывы слов.
    const rcv = e.receiver as unknown as Record<string, unknown>;
    try {
      if ('jitterBufferTarget' in rcv) rcv.jitterBufferTarget = JITTER_TARGET_MS;
      else if ('playoutDelayHint' in rcv) rcv.playoutDelayHint = JITTER_TARGET_MS / 1000;
    } catch {
      /* не поддерживается */
    }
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
    ensureMeter();
  };
  pc.onconnectionstatechange = () => {
    if (pc.connectionState === 'connected') retuneAll();
    // Повторная попытка — только со стороны того, кто звонил, чтобы не было встречных предложений.
    if (pc.connectionState === 'failed' && peer.initiator) {
      pc.restartIce();
      void makeOffer(peer, true);
    }
  };
  peers.set(socketId, peer);
  call.set({ peerCount: peers.size });
  retuneAll();
  return peer;
}

async function makeOffer(peer: Peer, iceRestart = false) {
  try {
    preferRed(peer.pc);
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
        await peer.pc.setRemoteDescription(remoteDesc(data.sdp));
        preferRed(peer.pc);
        const answer = await peer.pc.createAnswer();
        await peer.pc.setLocalDescription(answer);
        getSocket()?.emit('rtc:signal', { to: from, data: { sdp: peer.pc.localDescription } });
      } else if (peer) {
        await peer.pc.setRemoteDescription(remoteDesc(data.sdp));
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
  remoteSpeaking.delete(socketId);
  lastEnergy.delete(socketId);
  peers.delete(socketId);
  call.set({ peerCount: peers.size });
  retuneAll();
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
  const my = gen;
  bindSocket();
  await loadConfig();
  // Пока грузились настройки, человек ушёл с доски — не включаем микрофон.
  if (my !== gen) return;
  try {
    localStream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: { ideal: 1 }, sampleRate: { ideal: 48000 } },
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
  // Ушёл с доски, пока браузер спрашивал микрофон, — отпускаем микрофон и не входим в звонок.
  if (my !== gen) {
    localStream?.getTracks().forEach((t) => t.stop());
    localStream = null;
    return;
  }
  const myId = board.get().myId;
  if (localStream) {
    if (myId) trackMeter('self', myId, localStream);
    for (const t of localStream.getAudioTracks()) t.enabled = call.get().micOn;
  }
  for (const id of [...peers.keys()]) closePeer(id);
  call.set({ joined: true, joining: false, listenOnly: !localStream, micOn: localStream ? call.get().micOn : false });
  headphonesTip();
  await enterChannel(desiredChannel());
}

/**
 * Два устройства рядом без наушников слышат друг друга через воздух — подавление эха режет слова
 * («пр… вет»). Один раз подсказываем, как этого избежать.
 */
function headphonesTip() {
  try {
    if (localStorage.getItem('retro:tip:headphones')) return;
    localStorage.setItem('retro:tip:headphones', '1');
  } catch {
    return;
  }
  toast('Совет: если вы рядом с другим участником, наденьте наушники — иначе эхо будет обрезать слова', 'info', 8000);
}

export function leaveCall() {
  gen++;
  for (const id of [...peers.keys()]) closePeer(id);
  if (localStream) for (const t of localStream.getTracks()) t.stop();
  localStream = null;
  analysers.clear();
  remoteSpeaking.clear();
  lastEnergy.clear();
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
