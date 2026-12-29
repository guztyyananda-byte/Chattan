import type { LiveCapabilityItem } from '../utils/liveLogic.ts';

export interface StreamingAdapterStatus {
  provider: 'none' | 'rtmp_hls' | 'livekit' | 'agora';
  configured: boolean;
  rtmpIngestUrl: string | null;
  hlsBaseUrl: string | null;
  missingEnvVars: string[];
  paymentAdapter: {
    provider: 'none' | 'midtrans' | 'xendit' | 'stripe';
    configured: boolean;
    missingEnvVars: string[];
  };
  commissionPct: number;
  capabilities: LiveCapabilityItem[];
}

export function getStreamingAdapterStatus(): StreamingAdapterStatus {
  const rtmpIngestUrl = (process.env['LIVE_RTMP_INGEST_URL'] || '').trim() || null;
  const hlsBaseUrl = (process.env['LIVE_HLS_BASE_URL'] || '').trim() || null;
  const livekitUrl = (process.env['LIVEKIT_URL'] || '').trim() || null;
  const livekitKey = (process.env['LIVEKIT_API_KEY'] || '').trim() || null;
  const agoraAppId = (process.env['VITE_AGORA_APP_ID'] || '').trim() || null;

  let provider: StreamingAdapterStatus['provider'] = 'none';
  let configured = false;
  const missingEnvVars: string[] = [];

  if (rtmpIngestUrl && hlsBaseUrl) {
    provider = 'rtmp_hls';
    configured = true;
  } else if (livekitUrl && livekitKey) {
    provider = 'livekit';
    configured = true;
  } else if (agoraAppId) {
    provider = 'agora';
    configured = true;
  } else {
    missingEnvVars.push('LIVE_RTMP_INGEST_URL', 'LIVE_HLS_BASE_URL', 'LIVEKIT_URL', 'LIVEKIT_API_KEY');
  }

  const midtransKey = (process.env['MIDTRANS_SERVER_KEY'] || '').trim();
  const xenditKey = (process.env['XENDIT_SECRET_KEY'] || '').trim();
  const stripeKey = (process.env['STRIPE_SECRET_KEY'] || '').trim();

  let paymentProvider: StreamingAdapterStatus['paymentAdapter']['provider'] = 'none';
  let paymentConfigured = false;
  const paymentMissing: string[] = [];

  if (midtransKey) {
    paymentProvider = 'midtrans';
    paymentConfigured = true;
  } else if (xenditKey) {
    paymentProvider = 'xendit';
    paymentConfigured = true;
  } else if (stripeKey) {
    paymentProvider = 'stripe';
    paymentConfigured = true;
  } else {
    paymentMissing.push('MIDTRANS_SERVER_KEY', 'XENDIT_SECRET_KEY', 'STRIPE_SECRET_KEY');
  }

  const rawCommission = Number(process.env['LIVE_PLATFORM_COMMISSION_PCT'] ?? '30');
  const commissionPct = Number.isFinite(rawCommission)
    ? Math.min(90, Math.max(0, Math.floor(rawCommission)))
    : 30;

  const capabilities: LiveCapabilityItem[] = [
    {
      key: 'discovery_studio',
      labelId: 'Beranda, Jadwal & Studio Live',
      labelEn: 'Discovery, Schedule & Live Studio',
      status: 'completed',
      detailId: 'Tersimpan di PostgreSQL lengkap dengan kategori, visibilitas, preview kamera lokal & rotasi stream key (hash SHA-256).',
      detailEn: 'Persisted in PostgreSQL with categories, visibility, local camera preview & hashed stream key rotation.',
    },
    {
      key: 'realtime_chat',
      labelId: 'Live Chat Real-Time & Moderasi',
      labelEn: 'Real-Time Live Chat & Moderation',
      status: 'completed',
      detailId: 'WebSocket live chat, slow mode, followers-only, pin pesan, filter spam otomatis, timeout/ban & audit log.',
      detailEn: 'WebSocket live chat, slow mode, followers-only, pinned messages, spam filter, timeout/ban & audit log.',
    },
    {
      key: 'wallet_gifts',
      labelId: 'Gift Virtual & Buku Besar Koin',
      labelEn: 'Virtual Gifts & Coin Ledger',
      status: 'completed',
      detailId: 'Transaksi atomik database dengan validasi saldo server-side, idempotency txId unik & pembagian diamond kreator.',
      detailEn: 'Atomic DB transactions with server-side balance checks, unique txId idempotency & creator diamond split.',
    },
    {
      key: 'pk_battle',
      labelId: 'PK Battle, Follow & Ranking',
      labelEn: 'PK Battle, Follow & Rankings',
      status: 'completed',
      detailId: 'Skor kontribusi gift real-time, timer battle, follow kreator, leaderboard nyata & dashboard statistik kreator.',
      detailEn: 'Real-time gift contribution scoring, battle timer, creator follow, live leaderboard & creator analytics.',
    },
    {
      key: 'admin_safety',
      labelId: 'Monitoring Admin & Laporan Keamanan',
      labelEn: 'Admin Monitoring & Safety Reports',
      status: 'completed',
      detailId: 'Terhubung langsung ke Panel Admin: pemantauan stream aktif, terminasi darurat, dan penyelesaian laporan.',
      detailEn: 'Integrated into Admin Panel: active stream monitoring, emergency termination, and report resolution.',
    },
    {
      key: 'media_ingest',
      labelId: 'Server Media RTMP / HLS / SFU WebRTC',
      labelEn: 'RTMP / HLS / WebRTC SFU Media Server',
      status: configured ? 'completed' : 'requires_credentials',
      detailId: configured
        ? `Terhubung ke adapter ${provider.toUpperCase()}.`
        : 'Preview kamera/layar berjalan lokal di browser & URL HLS eksternal dapat diputar. Untuk siaran publik skala besar, set LIVE_RTMP_INGEST_URL + LIVE_HLS_BASE_URL atau LIVEKIT_URL.',
      detailEn: configured
        ? `Connected to ${provider.toUpperCase()} adapter.`
        : 'Local browser camera/screen preview and external HLS playback URLs work. For scalable broadcast ingest, configure LIVE_RTMP_INGEST_URL + LIVE_HLS_BASE_URL or LIVEKIT_URL.',
    },
    {
      key: 'payment_gateway',
      labelId: 'Payment Gateway Top-Up & Webhook',
      labelEn: 'Payment Gateway Top-Up & Webhooks',
      status: paymentConfigured ? 'partial' : 'requires_credentials',
      detailId: paymentConfigured
        ? `Adapter ${paymentProvider.toUpperCase()} terdeteksi. Sambungkan endpoint webhook terverifikasi sebelum membuka pembelian publik.`
        : 'Tidak ada transaksi palsu. Atur MIDTRANS_SERVER_KEY, XENDIT_SECRET_KEY, atau STRIPE_SECRET_KEY untuk mengaktifkan top-up nyata.',
      detailEn: paymentConfigured
        ? `${paymentProvider.toUpperCase()} adapter detected. Wire verified webhook signatures before opening public checkout.`
        : 'No fake transactions. Configure MIDTRANS_SERVER_KEY, XENDIT_SECRET_KEY, or STRIPE_SECRET_KEY to enable real top-ups.',
    },
    {
      key: 'native_mobile_vod',
      labelId: 'Aplikasi Native Android/iOS & Pipeline VOD/AI',
      labelEn: 'Native Android/iOS Apps & VOD/AI Pipeline',
      status: 'planned',
      detailId: 'Web app sudah responsif untuk mobile & desktop. Transcoding VOD otomatis, aplikasi Flutter/RN, dan subtitle AI siap dikembangkan pada fase berikutnya.',
      detailEn: 'Web app is responsive on mobile & desktop. Automated VOD transcoding, Flutter/RN native apps, and AI subtitles are planned next.',
    },
  ];

  return {
    provider,
    configured,
    rtmpIngestUrl,
    hlsBaseUrl,
    missingEnvVars,
    paymentAdapter: {
      provider: paymentProvider,
      configured: paymentConfigured,
      missingEnvVars: paymentMissing,
    },
    commissionPct,
    capabilities,
  };
}
