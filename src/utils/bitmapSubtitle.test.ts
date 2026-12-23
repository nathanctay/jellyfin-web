import { describe, expect, it } from 'vitest';

import { getBitmapSubtitleUrl } from './bitmapSubtitle';

const base = 'https://server/jellyfin/Videos/item/source/Subtitles/4/0';

describe('getBitmapSubtitleUrl', () => {
    it('fetches a VobSub track as Matroska, keeping the query string', () => {
        expect(getBitmapSubtitleUrl(`${base}/Stream.vobsub?ApiKey=abc`, { Codec: 'DVDSUB' }))
            .toBe(`${base}/Stream.mks?ApiKey=abc`);
        expect(getBitmapSubtitleUrl(`${base}/Stream.vobsub`, { Codec: 'vobsub' }))
            .toBe(`${base}/Stream.mks`);
    });

    it('leaves a VobSub URL alone when it already names another format', () => {
        expect(getBitmapSubtitleUrl(`${base}/Stream.mks?ApiKey=abc`, { Codec: 'dvdsub' }))
            .toBe(`${base}/Stream.mks?ApiKey=abc`);
    });

    it('leaves local file paths alone, e.g. an external .idx next to the video', () => {
        expect(getBitmapSubtitleUrl('/media/Movie (1992)/Movie.idx', { Codec: 'dvdsub' }))
            .toBe('/media/Movie (1992)/Movie.idx');
    });

    it('leaves other bitmap formats alone', () => {
        expect(getBitmapSubtitleUrl(`${base}/Stream.sup?ApiKey=abc`, { Codec: 'PGSSUB' }))
            .toBe(`${base}/Stream.sup?ApiKey=abc`);
        expect(getBitmapSubtitleUrl(`${base}/Stream.vobsub`, undefined), 'no codec to go by')
            .toBe(`${base}/Stream.vobsub`);
    });
});
