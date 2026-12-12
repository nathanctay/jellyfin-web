import DOMPurify from 'dompurify';
import escapeHtml from 'escape-html';
import markdownIt from 'markdown-it';

import imageLoader from 'components/images/imageLoader';
import globalize from 'lib/globalize';
import datetime from 'scripts/datetime';
import dom from 'utils/dom';
import { getItemBackdropImageUrl } from 'utils/jellyfin-apiclient/backdropImage';

import { getHeroGenres, getResumeInfo } from './detailHeroUtils';

import './detailHero.scss';

const HERO_PAGE_CLASS = 'detailHeroLayout';
const OVERVIEW_CLAMP_CLASS = 'detailHeroOverviewText-clamped';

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
}

/**
 * @param {HTMLElement} page
 * @param {Object} item
 * @param {Object} apiClient
 * @param {string|null} logoUrl
 */
export function renderDetailHero(page, item, apiClient, logoUrl) {
    renderHeroBackdrop(page, item, apiClient);
    renderHeroTitle(page, item, logoUrl);
    renderHeroMeta(page, item);
    renderHeroProgress(page, item);
    renderHeroOverview(page, item);
}

export function renderHeroProgress(page, item) {
    const container = page.querySelector('.detailHeroProgress');
    const resumeInfo = getResumeInfo(item.UserData?.PlaybackPositionTicks, item.RunTimeTicks);

    if (!resumeInfo) {
        container.classList.add('hide');
        return;
    }

    container.querySelector('.detailHeroProgressFill').style.width = resumeInfo.percent.toFixed(2) + '%';
    container.querySelector('.detailHeroProgressText').textContent =
        globalize.translate('TimeRemainingValue', datetime.getDisplayDuration(resumeInfo.remainingTicks));
    container.classList.remove('hide');
}

function renderHeroBackdrop(page, item, apiClient) {
    const backdrop = page.querySelector('.detailHeroBackdrop');
    // Only real backdrops: the generic helper falls back to the portrait poster,
    // which looks broken stretched across the hero.
    const url = item.BackdropImageTags?.length ?
        getItemBackdropImageUrl(apiClient, item, { maxWidth: dom.getScreenWidth() }) :
        undefined;

    page.querySelector('.detailHero').classList.toggle('detailHero-noBackdrop', !url);

    if (url) {
        imageLoader.lazyImage(backdrop, url);
    } else {
        backdrop.style.backgroundImage = '';
    }
}

function renderHeroTitle(page, item, logoUrl) {
    const logo = page.querySelector('.detailHeroLogo');
    const title = page.querySelector('.detailHeroTitle');

    title.textContent = item.Name || '';

    if (logoUrl) {
        logo.setAttribute('aria-label', item.Name || '');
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

function renderHeroMeta(page, item) {
    const parts = [];

    if (item.ProductionYear) {
        parts.push(`<span class="detailHeroMetaItem">${escapeHtml(String(item.ProductionYear))}</span>`);
    }

    if (item.OfficialRating) {
        parts.push(`<span class="detailHeroMetaItem detailHeroRating">${escapeHtml(item.OfficialRating)}</span>`);
    }

    if (item.RunTimeTicks) {
        parts.push(`<span class="detailHeroMetaItem">${escapeHtml(datetime.getDisplayDuration(item.RunTimeTicks))}</span>`);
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
