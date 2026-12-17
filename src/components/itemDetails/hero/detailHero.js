import DOMPurify from 'dompurify';
import escapeHtml from 'escape-html';
import markdownIt from 'markdown-it';

import imageLoader from 'components/images/imageLoader';
import mediaInfo from 'components/mediainfo/mediainfo';
import globalize from 'lib/globalize';
import datetime from 'scripts/datetime';
import dom from 'utils/dom';
import { getItemBackdropImageUrl } from 'utils/jellyfin-apiclient/backdropImage';

import { getEpisodeLabel, getHeroGenres, getPlayLabel, getResumeInfo, getSeriesYears } from './detailHeroUtils';

import './detailHero.scss';

const HERO_PAGE_CLASS = 'detailHeroLayout';
const OVERVIEW_CLAMP_CLASS = 'detailHeroOverviewText-clamped';

/**
 * What the hero's Play button plays, per page: the item itself for movies and episodes,
 * the next-up episode for a show (null until it is known, or when there is none).
 * @type {WeakMap<HTMLElement, {target: Object|null, showEpisodeLabel: boolean}>}
 */
const playStates = new WeakMap();

export function isHeroLayout(page) {
    return page.classList.contains(HERO_PAGE_CLASS);
}

export function setHeroLayout(page, enabled) {
    page.classList.toggle(HERO_PAGE_CLASS, enabled);
    page.querySelector('.detailHero').classList.toggle('hide', !enabled);
}

/** Binds the hero's own controls. Call once per view. */
export function bindDetailHero(page) {
    page.querySelector('.detailHeroOverviewToggle').addEventListener('click', function () {
        const overview = page.querySelector('.detailHeroOverviewText');
        const isClamped = overview.classList.toggle(OVERVIEW_CLAMP_CLASS);
        this.textContent = globalize.translate(isClamped ? 'ShowMore' : 'ShowLess');
    });

    // The end time shows when Play is hovered or focused, so work it out afresh then:
    // the page may have been open a while.
    const playButton = page.querySelector('.detailHeroPlayButton');
    playButton.addEventListener('pointerenter', () => renderHeroEndsAt(page));
    playButton.addEventListener('focus', () => renderHeroEndsAt(page));
}

/**
 * @param {HTMLElement} page
 * @param {Object} item - A movie, show or episode.
 * @param {Object} apiClient
 * @param {{logoUrl?: string|null, seriesUrl?: string|null}} [options]
 *   logoUrl: the item's (or its show's) logo. seriesUrl: where the title links to on an episode.
 */
export function renderDetailHero(page, item, apiClient, options = {}) {
    renderHeroBackdrop(page, item, apiClient);
    renderHeroTitle(page, item, options.logoUrl, options.seriesUrl);
    renderHeroMeta(page, item);
    renderHeroOverview(page, item);
}

/**
 * Sets what the Play button plays and renders its label, restart button, progress and end time.
 * @param {HTMLElement} page
 * @param {Object|null} target - Item to play; null leaves Play on the page item without progress.
 * @param {{showEpisodeLabel?: boolean, displayTarget?: Object}} [options]
 *   showEpisodeLabel: name the episode in the label ("Resume S2:E3").
 *   displayTarget: what the label, progress and end time describe, when not the target itself,
 *   e.g. the target with its default version's runtime and progress.
 */
export function setHeroPlayTarget(page, target, options = {}) {
    playStates.set(page, {
        target,
        displayTarget: options.displayTarget ?? target,
        showEpisodeLabel: !!options.showEpisodeLabel
    });
    renderHeroPlayState(page);
}

export function getHeroPlayTarget(page) {
    return playStates.get(page)?.target ?? null;
}

/**
 * What a Play button for this target says, and its progress line if it can resume.
 * @param {Object|null} target
 * @param {boolean} showEpisodeLabel - Name the episode ("Resume S2:E3").
 * @returns {{title: string, label: string, canResume: boolean, percent: number, progressText: string}}
 */
export function getHeroPlayState(target, showEpisodeLabel) {
    const { title, label } = getPlayLabel(target, showEpisodeLabel, key => globalize.translate(key));
    const episodeLabel = target && showEpisodeLabel ? getEpisodeLabel(target) : '';
    const resumeInfo = target ? getResumeInfo(target.UserData?.PlaybackPositionTicks, target.RunTimeTicks) : null;

    if (!resumeInfo) {
        return { title, label, canResume: false, percent: 0, progressText: '' };
    }

    const remainingText = globalize.translate('TimeRemainingValue', datetime.getDisplayDuration(resumeInfo.remainingTicks));
    return {
        title,
        label,
        canResume: true,
        percent: resumeInfo.percent,
        progressText: episodeLabel ? `${episodeLabel} · ${remainingText}` : remainingText
    };
}

/** Re-renders the play state, e.g. after the target's user data changed. */
export function renderHeroPlayState(page) {
    const { displayTarget, showEpisodeLabel } = playStates.get(page) ?? { displayTarget: null, showEpisodeLabel: false };
    const state = getHeroPlayState(displayTarget, showEpisodeLabel);

    const playButton = page.querySelector('.detailHeroPlayButton');
    playButton.title = state.title;
    playButton.querySelector('.detailHeroPlayLabel').textContent = state.label;

    // Restart only makes sense when there is a position to restart from.
    page.querySelector('.detailHero .btnReplay').classList.toggle('hide', !state.canResume);

    const hasEndsAt = renderHeroEndsAt(page);

    // Something not started has no progress, but on small screens the line still gives its end
    // time (detailHero.scss shows it there, in place of the Play button's segment).
    const progress = page.querySelector('.detailHeroProgress');
    progress.classList.toggle('hide', !state.canResume && !hasEndsAt);
    progress.classList.toggle('detailHeroProgress-endsOnly', !state.canResume);
    progress.querySelector('.detailHeroProgressFill').style.width = state.percent.toFixed(2) + '%';
    progress.querySelector('.detailHeroProgressText').textContent = state.progressText;
}

/**
 * When the Play target would end if started now: in the Play button's segment that slides in
 * on hover, and in the progress line, which small screens show instead. Movies and episodes
 * only: on a show (whose target is the next episode) it would read as being about the show.
 * @returns {boolean} Whether there is an end time.
 */
function renderHeroEndsAt(page) {
    const { displayTarget, showEpisodeLabel } = playStates.get(page) ?? { displayTarget: null, showEpisodeLabel: false };
    const time = displayTarget && !showEpisodeLabel ? getEndsAtTime(displayTarget) : null;

    const playButton = page.querySelector('.detailHeroPlayButton');
    playButton.querySelector('.detailHeroPlayEndsTime').textContent = time ?? '';
    playButton.classList.toggle('detailHeroPlayButton-endsAt', !!time);

    page.querySelector('.detailHeroProgressEndsAt').textContent = time ? globalize.translate('EndsAtValue', time) : '';
    return !!time;
}

/** "10:42 PM", counting from the resume point; null when there is no end to give. */
function getEndsAtTime(target) {
    // getEndsAt decides whether there is one: a video with a runtime that is not a live program.
    if (!mediaInfo.getEndsAt(target)) {
        return null;
    }

    return mediaInfo.getEndsAtFromPosition(target.RunTimeTicks, target.UserData?.PlaybackPositionTicks, 1, false);
}

function renderHeroBackdrop(page, item, apiClient) {
    const backdrop = page.querySelector('.detailHeroBackdrop');
    // Only real backdrops (an episode uses its show's): the generic helper otherwise falls
    // back to the portrait poster, which looks broken stretched across the hero.
    const hasBackdrop = !!item.BackdropImageTags?.length || !!item.ParentBackdropImageTags?.length;
    const url = hasBackdrop ?
        getItemBackdropImageUrl(apiClient, item, { maxWidth: dom.getScreenWidth() }) :
        undefined;

    page.querySelector('.detailHero').classList.toggle('detailHero-noBackdrop', !url);

    if (url) {
        imageLoader.lazyImage(backdrop, url);
    } else {
        backdrop.style.backgroundImage = '';
    }
}

function renderHeroTitle(page, item, logoUrl, seriesUrl) {
    const logo = page.querySelector('.detailHeroLogo');
    const title = page.querySelector('.detailHeroTitle');
    const subtitle = page.querySelector('.detailHeroSubtitle');
    const titleLink = page.querySelector('.detailHeroTitleLink');
    const isEpisode = item.Type === 'Episode';
    // An episode is headed by its show; the episode itself goes in the subtitle.
    const titleText = (isEpisode ? item.SeriesName : item.Name) || item.Name || '';

    title.textContent = titleText;

    if (seriesUrl) {
        titleLink.setAttribute('href', seriesUrl);
    } else {
        titleLink.removeAttribute('href');
    }

    if (isEpisode) {
        const episodeLabel = getEpisodeLabel(item);
        subtitle.textContent = [episodeLabel, item.Name].filter(Boolean).join(' · ');
        subtitle.classList.toggle('hide', !subtitle.textContent);
    } else {
        subtitle.textContent = '';
        subtitle.classList.add('hide');
    }

    if (logoUrl) {
        logo.setAttribute('aria-label', titleText);
        imageLoader.setLazyImage(logo, logoUrl);
        logo.classList.remove('hide');
        title.classList.add('hide');
    } else {
        logo.style.backgroundImage = '';
        logo.removeAttribute('aria-label');
        logo.classList.add('hide');
        title.classList.remove('hide');
    }
}

export function getHeroYear(item) {
    if (item.Type === 'Series') {
        return getSeriesYears(item);
    }

    return item.ProductionYear ? String(item.ProductionYear) : '';
}

export function getHeroLength(item) {
    // A show's runtime is a per-episode average; its season count says more.
    if (item.Type === 'Series') {
        if (!item.ChildCount) {
            return '';
        }

        const seasonsLabel = globalize.translate(item.ChildCount === 1 ? 'Season' : 'TypeOptionPluralSeason');
        return `${item.ChildCount} ${seasonsLabel}`;
    }

    return item.RunTimeTicks ? datetime.getDisplayDuration(item.RunTimeTicks) : '';
}

function renderHeroMeta(page, item) {
    const parts = [];
    const year = getHeroYear(item);
    const length = getHeroLength(item);

    if (year) {
        parts.push(`<span class="detailHeroMetaItem">${escapeHtml(year)}</span>`);
    }

    if (item.OfficialRating) {
        parts.push(`<span class="detailHeroMetaItem detailHeroRating">${escapeHtml(item.OfficialRating)}</span>`);
    }

    if (length) {
        parts.push(`<span class="detailHeroMetaItem">${escapeHtml(length)}</span>`);
    }

    const genres = getHeroGenres(item);
    if (genres.length) {
        parts.push(`<span class="detailHeroMetaItem detailHeroGenres">${genres.map(escapeHtml).join(' · ')}</span>`);
    }

    const meta = page.querySelector('.detailHeroMeta');
    meta.innerHTML = parts.join('');
    meta.classList.toggle('hide', !parts.length);
}

function renderHeroOverview(page, item) {
    const container = page.querySelector('.detailHeroOverview');
    const overview = page.querySelector('.detailHeroOverviewText');
    const toggle = page.querySelector('.detailHeroOverviewToggle');
    // eslint-disable-next-line sonarjs/disabled-auto-escaping
    const html = DOMPurify.sanitize(markdownIt({ html: true }).render(item.Overview || ''));

    if (!html) {
        overview.innerHTML = '';
        container.classList.add('hide');
        return;
    }

    overview.innerHTML = '<bdi>' + html + '</bdi>';
    for (const anchor of overview.querySelectorAll('a')) {
        anchor.setAttribute('target', '_blank');
    }

    overview.classList.add(OVERVIEW_CLAMP_CLASS);
    toggle.textContent = globalize.translate('ShowMore');
    toggle.classList.add('hide');
    container.classList.remove('hide');

    // Measure after layout so the clamp has been applied.
    requestAnimationFrame(() => {
        const isOverflowing = overview.scrollHeight - overview.clientHeight > 2;
        toggle.classList.toggle('hide', !isOverflowing);
    });
}
