import React, { type FC } from 'react';

import { ItemAction } from 'constants/itemAction';

import { getCardPlayCaption, getCardPlayTitle } from '../cardPlay';

import type { ItemDto } from 'types/base/models/item-dto';

interface CardPlayButtonProps {
    item: ItemDto;
}

/**
 * The round Play button of a card's hover overlay; the same markup as cardPlay.js's
 * getCardPlayButtonHtml, so the same styles, caption and click handling apply.
 * A show's caption is filled in by cardPlay.js when the card is hovered.
 */
const CardPlayButton: FC<CardPlayButtonProps> = ({ item }) => {
    const { label, detail } = getCardPlayCaption(item);

    return (
        <button
            type='button'
            className='cardOverlayButton cardOverlayButton-hover itemAction cardPlayButton'
            data-action={ItemAction.Resume}
            title={getCardPlayTitle(item)}
        >
            <span className='material-icons cardPlayButtonIcon play_arrow' aria-hidden='true' />
            <span className='cardPlayButtonCaption'>
                <span className='cardPlayButtonLabel'>{label}</span>
                <span className='cardPlayButtonDetail'>{detail}</span>
            </span>
        </button>
    );
};

export default CardPlayButton;
