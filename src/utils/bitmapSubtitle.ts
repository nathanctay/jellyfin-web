import type { MediaStream } from '@jellyfin/sdk/lib/generated-client/models/media-stream';

export const VOBSUB_SUBTITLE_CODECS = ['dvdsub', 'vobsub'];

/**
 * The URL to fetch a bitmap subtitle track from. The server names a VobSub track's delivery URL
 * Stream.vobsub, but some servers (e.g. 12.1) fail to extract that format while serving the same
 * track as Matroska, which is the container the device profile asks for and libbitsub reads.
 */
export function getBitmapSubtitleUrl(url: string, track: Pick<MediaStream, 'Codec'> | undefined) {
    const codec = (track?.Codec || '').toLowerCase();
    if (!VOBSUB_SUBTITLE_CODECS.includes(codec)) {
        return url;
    }

    return url.replace(/\/Stream\.vobsub(?=[?#]|$)/i, '/Stream.mks');
}
