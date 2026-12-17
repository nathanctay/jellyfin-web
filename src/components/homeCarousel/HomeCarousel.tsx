import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
// eslint-disable-next-line import/no-unresolved
import { Swiper, SwiperSlide } from 'swiper/react';
// eslint-disable-next-line import/no-unresolved
import { Autoplay, EffectFade } from 'swiper/modules';
import type { Swiper as SwiperType } from 'swiper';

import type { BaseItemDto } from '@jellyfin/sdk/lib/generated-client/models/base-item-dto';
import type { ApiClient } from 'jellyfin-apiclient';

import { BlurhashCanvas } from 'react-blurhash';

import globalize from 'lib/globalize';
import { ServerConnections } from 'lib/jellyfin-apiclient';
import { appRouter } from 'components/router/appRouter';
import { playbackManager } from 'components/playback/playbackmanager';
import { getHeroLength, getHeroPlayState, getHeroYear } from 'components/itemDetails/hero/detailHero';
import { getHeroGenres } from 'components/itemDetails/hero/detailHeroUtils';
import { getNextUpEpisode, playWithVersionChoice } from 'components/itemDetails/hero/heroPlayback';
import VersionMenu from 'components/itemDetails/hero/versionMenu';
import { getItemBackdropImageUrl } from 'utils/jellyfin-apiclient/backdropImage';
import Events from 'utils/events';
import { getCarouselPlaylist } from 'scripts/settings/webSettings';
import * as userSettings from 'scripts/settings/userSettings';

import { readRowCache, writeRowCache } from '../homesections/sections/customRowsUtils';
import {
    getBackdropFillSize,
    getSlideBackdropBlurhash,
    getSlideLabel,
    isNearActiveSlide,
    mergeCarouselItems
} from './carouselUtils';
import CarouselProgressBar from './CarouselProgressBar';

// eslint-disable-next-line import/no-unresolved
import 'swiper/css';
// eslint-disable-next-line import/no-unresolved
import 'swiper/css/effect-fade';
import './homeCarousel.scss';

const CAROUSEL_DURATION_MS = 7000;
const MAX_SLIDES = 10;
const ITEM_FIELDS = 'PrimaryImageAspectRatio,Path,Tags,Overview,Genres,ChildCount,BackdropImageTags,ParentBackdropItemId,ParentBackdropImageTags,ImageTags';

// Stale-while-revalidate window: anything cached within a day renders immediately
// while a fresh fetch updates the cache for the next visit.
const CAROUSEL_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

interface CarouselCacheEntry {
    items: BaseItemDto[];
    playlistIds: string[];
}

async function fetchPlaylistItems(apiClient: ApiClient, userId: string): Promise<BaseItemDto[]> {
    const playlistName: string = await getCarouselPlaylist();
    if (!playlistName) return [];

    const playlists = await apiClient.getItems(userId, {
        IncludeItemTypes: 'Playlist',
        Recursive: true,
        Limit: 100
    });
    const playlist = (playlists.Items ?? []).find(
        (p) => (p.Name || '').toLowerCase() === playlistName.toLowerCase()
    );
    if (!playlist?.Id) return [];

    const children = await apiClient.getItems(userId, {
        ParentId: playlist.Id,
        Limit: MAX_SLIDES,
        Fields: ITEM_FIELDS
    });
    return children.Items ?? [];
}

async function fetchFillItems(apiClient: ApiClient, userId: string): Promise<BaseItemDto[]> {
    const result = await apiClient.getItems(userId, {
        IncludeItemTypes: 'Movie,Series',
        Recursive: true,
        SortBy: 'Random',
        Filters: 'IsUnplayed',
        HasOverview: true,
        ImageTypes: 'Logo,Backdrop',
        Limit: MAX_SLIDES,
        Fields: ITEM_FIELDS
    });
    return (result.Items ?? []).filter((item) => item.ImageTags?.Logo);
}

function useCarouselItems() {
    const [items, setItems] = useState<BaseItemDto[]>([]);
    const [playlistIds, setPlaylistIds] = useState<Set<string>>(new Set());

    useEffect(() => {
        const apiClient = ServerConnections.currentApiClient();
        if (!apiClient) return;

        const userId = apiClient.getCurrentUserId();

        // Serve the last result immediately so the first slide (and its already
        // browser-cached backdrop) paints without waiting on the API; the fresh
        // fetch below updates the cache for the next visit, keeping fills rotating.
        const cacheKey = `carousel:${apiClient.serverId()}:${userId}`;
        const cached = readRowCache<CarouselCacheEntry>(cacheKey, CAROUSEL_CACHE_MAX_AGE_MS);
        const hasCached = !!cached?.items?.length;
        if (hasCached) {
            setPlaylistIds(new Set(cached.playlistIds));
            setItems(cached.items);
        }

        const playlistPromise = fetchPlaylistItems(apiClient, userId).catch((err: unknown) => {
            console.error('[HomeCarousel] playlist items failed', err);
            return [] as BaseItemDto[];
        });
        const fillPromise = fetchFillItems(apiClient, userId).catch((err: unknown) => {
            console.error('[HomeCarousel] suggestion items failed', err);
            return [] as BaseItemDto[];
        });

        Promise.all([playlistPromise, fillPromise]).then(([playlistItems, fillItems]) => {
            const ids = new Set<string>();
            playlistItems.forEach((item) => {
                if (item.Id) ids.add(item.Id);
            });
            const merged = mergeCarouselItems(playlistItems, fillItems, MAX_SLIDES);
            if (merged.length) {
                writeRowCache(cacheKey, {
                    items: merged,
                    playlistIds: Array.from(ids)
                } satisfies CarouselCacheEntry);
            }
            if (!hasCached) {
                setPlaylistIds(ids);
                setItems(merged);
            }
        }).catch((err: unknown) => {
            console.error('[HomeCarousel] failed to load items', err);
        });
    }, []);

    return { items, playlistIds };
}

/**
 * What a slide's Play button plays: a show's next episode (null when there is none, so the
 * show itself plays), otherwise the item re-fetched with its versions and current progress
 * (the cached slide data can be a day old).
 */
function fetchPlayTarget(apiClient: ApiClient, item: BaseItemDto): Promise<BaseItemDto | null> {
    if (!item.Id) return Promise.resolve(null);
    if (item.Type === 'Series') return getNextUpEpisode(apiClient, item.Id);
    return apiClient.getItem(apiClient.getCurrentUserId(), item.Id);
}

// Same line as the details page hero: years, rating, length, genres.
function SlideMeta({ item }: Readonly<{ item: BaseItemDto }>) {
    const year: string = getHeroYear(item);
    const length: string = getHeroLength(item);
    const genres = getHeroGenres(item);

    if (!year && !item.OfficialRating && !length && !genres.length) return null;

    return (
        <div className='detailHeroMeta homeCarouselMeta'>
            {year && <span className='detailHeroMetaItem'>{year}</span>}
            {item.OfficialRating && (
                <span className='detailHeroMetaItem detailHeroRating'>{item.OfficialRating}</span>
            )}
            {length && <span className='detailHeroMetaItem'>{length}</span>}
            {genres.length > 0 && (
                <span className='detailHeroMetaItem detailHeroGenres'>{genres.join(' · ')}</span>
            )}
        </div>
    );
}

type CarouselSlideProps = {
    item: BaseItemDto
    apiClient: ApiClient
    isPlaylistItem: boolean
    isFavorite: boolean
    shouldLoadImage: boolean
    /** undefined until loaded; null when a show has no next episode. */
    playTarget: BaseItemDto | null | undefined
    onPlay: (item: BaseItemDto, button: HTMLElement) => void
    onMore: (item: BaseItemDto) => void
    onToggleFavorite: (item: BaseItemDto, current: boolean) => void
};

function CarouselSlideContent({
    item,
    apiClient,
    isPlaylistItem,
    isFavorite,
    shouldLoadImage,
    playTarget,
    onPlay,
    onMore,
    onToggleFavorite
}: Readonly<CarouselSlideProps>) {
    const handlePlay = useCallback(
        (e: React.MouseEvent<HTMLButtonElement>) => onPlay(item, e.currentTarget),
        [onPlay, item]
    );
    const handleMore = useCallback(() => onMore(item), [onMore, item]);
    const handleFavorite = useCallback(
        () => onToggleFavorite(item, isFavorite),
        [onToggleFavorite, item, isFavorite]
    );

    // Once told to load, stay loaded; slides never download their backdrop twice.
    const [loadStarted, setLoadStarted] = useState(shouldLoadImage);
    const [backdropLoaded, setBackdropLoaded] = useState(false);
    useEffect(() => {
        if (shouldLoadImage) setLoadStarted(true);
    }, [shouldLoadImage]);

    const fillSize = getBackdropFillSize(window.innerWidth, window.devicePixelRatio);
    const backdropUrl = getItemBackdropImageUrl(
        apiClient,
        item,
        { ...fillSize, quality: 80 },
        1
    );

    useEffect(() => {
        if (!loadStarted || !backdropUrl) return;

        const img = new Image();
        img.src = backdropUrl;
        if (img.complete) {
            setBackdropLoaded(true);
            return;
        }
        img.onload = () => setBackdropLoaded(true);
        img.onerror = () => setBackdropLoaded(true);
        return () => {
            img.onload = null;
            img.onerror = null;
        };
    }, [loadStarted, backdropUrl]);

    const blurhash = getSlideBackdropBlurhash(item);
    // Fill items carry no label (the old "Suggestions" tag); playlist items keep
    // their custom "carousel:" tag or the default "Featured" badge.
    const label = getSlideLabel(item, isPlaylistItem, 'Featured', '');
    const logoTag = item.ImageTags?.Logo;
    const logoUrl = logoTag && item.Id ?
        apiClient.getScaledImageUrl(item.Id, { type: 'Logo', tag: logoTag, maxHeight: 280 }) :
        null;
    const favoriteLabel = globalize.translate(isFavorite ? 'Favorite' : 'AddToFavorites');
    const moreLabel = globalize.translate('ButtonMore');
    const playState = getHeroPlayState(playTarget ?? null, item.Type === 'Series');

    return (
        <div className='homeCarouselContainer'>
            {!backdropLoaded && blurhash && userSettings.enableBlurhash() && (
                <BlurhashCanvas
                    hash={blurhash}
                    width={20}
                    height={20}
                    punch={1}
                    className='homeCarouselBlurhash'
                />
            )}
            <div
                className='homeCarouselBackdrop'
                style={loadStarted && backdropUrl ?
                    { backgroundImage: `url(${backdropUrl})`, opacity: backdropLoaded ? 1 : 0 } :
                    { opacity: 0 }}
            />
            <div className='homeCarouselContent'>
                {label && <div className='homeCarouselLabel'>{label}</div>}
                {logoUrl ? (
                    <img className='homeCarouselLogo' src={logoUrl} alt={item.Name ?? ''} />
                ) : (
                    <h2 className='homeCarouselTitle'>{item.Name}</h2>
                )}
                <SlideMeta item={item} />
                {item.Overview && (
                    <p className='homeCarouselOverview'>{item.Overview}</p>
                )}
                <div className='detailHeroActions homeCarouselActions'>
                    {playbackManager.canPlay(item) && (
                        // The version menu is inserted after the button; this wrapper keeps
                        // that foreign node out of the list of children React manages.
                        <span className='homeCarouselPlayAnchor'>
                            <button
                                type='button'
                                className='emby-button detailHeroPlayButton'
                                onClick={handlePlay}
                                title={playState.title}
                                aria-haspopup='menu'
                            >
                                <span className='material-icons' aria-hidden>play_arrow</span>
                                <span className='detailHeroPlayLabel'>{playState.label}</span>
                            </button>
                        </span>
                    )}
                    <button
                        type='button'
                        className={'emby-button detailHeroIconButton btnFavorite' + (isFavorite ? ' btnFavorite-active' : '')}
                        onClick={handleFavorite}
                        aria-label={favoriteLabel}
                        title={favoriteLabel}
                    >
                        <span className='material-icons' aria-hidden>
                            {isFavorite ? 'favorite' : 'favorite_border'}
                        </span>
                    </button>
                    <button
                        type='button'
                        className='emby-button detailHeroIconButton'
                        onClick={handleMore}
                        aria-label={moreLabel}
                        title={moreLabel}
                    >
                        <span className='material-icons' aria-hidden>info_outline</span>
                    </button>
                </div>
                {playState.canResume && (
                    <div className='detailHeroProgress'>
                        <div className='detailHeroProgressBar'>
                            <div className='detailHeroProgressFill' style={{ width: `${playState.percent.toFixed(2)}%` }} />
                        </div>
                        <span className='detailHeroProgressText'>{playState.progressText}</span>
                    </div>
                )}
            </div>
        </div>
    );
}

type PlayTargets = Record<string, BaseItemDto | null>;

/**
 * Loads the play target of the slides around the active one, so their Play buttons can say
 * "Resume S2:E1". Forgets them all when playback stops, since progress has changed.
 */
function useSlidePlayTargets(apiClient: ApiClient | undefined, items: BaseItemDto[], activeIndex: number) {
    const [playTargets, setPlayTargets] = useState<PlayTargets>({});
    const [generation, setGeneration] = useState(0);
    const requested = useRef(new Set<string>());
    const latest = useRef<PlayTargets>({});
    latest.current = playTargets;

    useEffect(() => {
        const onPlaybackStop = () => {
            requested.current.clear();
            setPlayTargets({});
            setGeneration((value) => value + 1);
        };
        Events.on(playbackManager, 'playbackstop', onPlaybackStop);
        return () => Events.off(playbackManager, 'playbackstop', onPlaybackStop);
    }, []);

    useEffect(() => {
        if (!apiClient) return;

        for (const [index, item] of items.entries()) {
            const itemId = item.Id;
            if (!itemId || requested.current.has(itemId) || !isNearActiveSlide(index, activeIndex, items.length)) continue;

            requested.current.add(itemId);
            fetchPlayTarget(apiClient, item).then((target) => {
                setPlayTargets((prev) => ({ ...prev, [itemId]: target }));
            }).catch((err: unknown) => {
                console.error('[HomeCarousel] failed to load play target', err);
                requested.current.delete(itemId);
            });
        }
    }, [apiClient, items, activeIndex, generation]);

    /** The loaded target, or a fresh fetch when Play is pressed before it arrived. */
    const resolvePlayTarget = useCallback((item: BaseItemDto): Promise<BaseItemDto | null> => {
        const loaded = item.Id ? latest.current[item.Id] : undefined;
        if (loaded !== undefined || !apiClient) return Promise.resolve(loaded ?? null);
        return fetchPlayTarget(apiClient, item);
    }, [apiClient]);

    return { playTargets, resolvePlayTarget };
}

export default function HomeCarousel() {
    const { items, playlistIds } = useCarouselItems();
    const [activeIndex, setActiveIndex] = useState(0);
    const [favoriteOverrides, setFavoriteOverrides] = useState<Record<string, boolean>>({});
    // While the version menu is open the slide must not change under it.
    const [menuOpen, setMenuOpen] = useState(false);
    const [autoplayCycle, setAutoplayCycle] = useState(0);
    const swiperRef = useRef<SwiperType | null>(null);
    const apiClient = useMemo(() => ServerConnections.currentApiClient(), []);
    const { playTargets, resolvePlayTarget } = useSlidePlayTargets(apiClient, items, activeIndex);

    const versionMenu = useMemo(() => new VersionMenu({
        onOpenChange: (open: boolean) => {
            const autoplay = swiperRef.current?.autoplay;
            if (open) {
                autoplay?.stop();
            } else {
                autoplay?.start();
                setAutoplayCycle((value) => value + 1);
            }
            setMenuOpen(open);
        }
    }), []);

    useEffect(() => () => versionMenu.close(), [versionMenu]);

    const onSwiper = useCallback((swiper: SwiperType) => {
        swiperRef.current = swiper;
    }, []);

    const onSlideChange = useCallback((swiper: SwiperType) => {
        versionMenu.close();
        setActiveIndex(swiper.realIndex);
    }, [versionMenu]);

    const onProgressClick = useCallback((index: number) => {
        swiperRef.current?.slideTo(index);
    }, []);

    const onPrev = useCallback(() => {
        swiperRef.current?.slidePrev();
    }, []);

    const onNext = useCallback(() => {
        swiperRef.current?.slideNext();
    }, []);

    const onPlay = useCallback((item: BaseItemDto, button: HTMLElement) => {
        resolvePlayTarget(item).then((target) => {
            playWithVersionChoice(target ?? item, button, versionMenu, true);
        }).catch((err: unknown) => {
            console.error('[HomeCarousel] play failed', err);
        });
    }, [resolvePlayTarget, versionMenu]);

    const onMore = useCallback((item: BaseItemDto) => {
        appRouter.showItem(item);
    }, []);

    const onToggleFavorite = useCallback((item: BaseItemDto, current: boolean) => {
        const client = ServerConnections.currentApiClient();
        if (!client || !item.Id) return;

        const itemId = item.Id;
        const next = !current;
        setFavoriteOverrides((prev) => ({ ...prev, [itemId]: next }));
        client.updateFavoriteStatus(client.getCurrentUserId(), itemId, next).catch((err: unknown) => {
            console.error('[HomeCarousel] favorite toggle failed', err);
            setFavoriteOverrides((prev) => ({ ...prev, [itemId]: current }));
        });
    }, []);

    if (!items.length || !apiClient) {
        return null;
    }

    return (
        <div className='homeCarouselWrapper'>
            <Swiper
                modules={[EffectFade, Autoplay]}
                effect='fade'
                fadeEffect={{ crossFade: true }}
                autoplay={{ delay: CAROUSEL_DURATION_MS, disableOnInteraction: false }}
                onSwiper={onSwiper}
                onSlideChange={onSlideChange}
                className='homeCarouselSwiper'
                allowTouchMove={true}
                loop={items.length > 1}
            >
                {items.map((item, index) => (
                    <SwiperSlide key={item.Id}>
                        <CarouselSlideContent
                            item={item}
                            apiClient={apiClient}
                            isPlaylistItem={item.Id ? playlistIds.has(item.Id) : false}
                            isFavorite={item.Id ? (favoriteOverrides[item.Id] ?? item.UserData?.IsFavorite ?? false) : false}
                            shouldLoadImage={isNearActiveSlide(index, activeIndex, items.length)}
                            playTarget={item.Id ? playTargets[item.Id] : undefined}
                            onPlay={onPlay}
                            onMore={onMore}
                            onToggleFavorite={onToggleFavorite}
                        />
                    </SwiperSlide>
                ))}
            </Swiper>
            {items.length > 1 && (
                <>
                    <button
                        type='button'
                        className='homeCarouselNav homeCarouselNav--prev'
                        onClick={onPrev}
                        aria-label={globalize.translate('Previous')}
                        title={globalize.translate('Previous')}
                    >
                        <span className='material-icons' aria-hidden>chevron_left</span>
                    </button>
                    <button
                        type='button'
                        className='homeCarouselNav homeCarouselNav--next'
                        onClick={onNext}
                        aria-label={globalize.translate('Next')}
                        title={globalize.translate('Next')}
                    >
                        <span className='material-icons' aria-hidden>chevron_right</span>
                    </button>
                </>
            )}
            <CarouselProgressBar
                count={items.length}
                activeIndex={activeIndex}
                durationMs={CAROUSEL_DURATION_MS}
                paused={menuOpen}
                cycle={autoplayCycle}
                onSelect={onProgressClick}
            />
        </div>
    );
}
