'use client'

import '@/styles/user.scss';
import {useAuthManager} from "@/app/(context)/authContext";

// Bare-bones profile: what the signed-in session already knows, no extra request
export default function ProfilePage() {
    const {user, gmGames, playerGames, gamesLoading} = useAuthManager();
    if (!user) return null; // signed out: the auth context sends you to the login page

    // Same name and picture as the account menu
    const name: string = user.userMetadata?.name ?? `Player`;
    const avatar: string | undefined = user.userMetadata?.avatarUrl ?? user.userMetadata?.picture;
    const since = user.createdAt ? new Date(user.createdAt).toLocaleDateString() : ``;

    return (
        <div className="account-page" data-page="profile">
            <section className="panel profile">
                <header className="panel__bar">
                    <div className="panel__title">
                        <span className="panel__name">Profile</span>
                    </div>
                </header>
                <div className="panel__body">
                    <div className="profile__identity">
                        {avatar
                            ? <img className="profile__avatar" src={avatar} alt=""
                                   referrerPolicy="no-referrer"/>
                            : <div className="profile__avatar profile__avatar--fallback">
                                {name.charAt(0).toUpperCase()}
                            </div>}
                        <div className="profile__text">
                            <div className="profile__name">{name}</div>
                            {since && <div className="panel__hint">Member since {since}</div>}
                        </div>
                    </div>
                    {!gamesLoading &&
                      <p className="panel__hint">Running {gmGames.length} · Playing {playerGames.length}</p>}
                </div>
            </section>
        </div>
    );
}
