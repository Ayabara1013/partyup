"use client";

import {AuthManagerProvider} from "@/app/(context)/authContext";
import {PopupModalProvider} from "@/app/(context)/popupModalContext";
import {ContextMenuProvider} from "@/app/(context)/contextMenuContext";
import {HoverPopupProvider} from "@/app/(context)/hoverPopupContext";
import {UserThemeProvider} from "@/components/ui/userTheme";
import {ReactNode} from "react";

export default function Providers({children}: { children: ReactNode }) {
    return (
        <AuthManagerProvider>
            {/* The signed-in user's own CSS (fableUpdates2 task 27), on every page */}
            <UserThemeProvider>
                <PopupModalProvider>
                    <ContextMenuProvider>
                        {/* Popups shown on hover, over the whole page (fableUpdates2 task 71) */}
                        <HoverPopupProvider>
                            {children}
                        </HoverPopupProvider>
                    </ContextMenuProvider>
                </PopupModalProvider>
            </UserThemeProvider>
        </AuthManagerProvider>
    );
}