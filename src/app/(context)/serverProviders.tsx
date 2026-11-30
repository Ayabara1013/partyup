"use client";

import {AuthManagerProvider} from "@/app/(context)/authContext";
import {PopupModalProvider} from "@/app/(context)/popupModalContext";
import {ContextMenuProvider} from "@/app/(context)/contextMenuContext";
import {UserThemeProvider} from "@/components/ui/userTheme";
import {ReactNode} from "react";

export default function Providers({children}: { children: ReactNode }) {
    return (
        <AuthManagerProvider>
            {/* The signed-in user's own CSS (fableUpdates2 task 27), on every page */}
            <UserThemeProvider>
                <PopupModalProvider>
                    <ContextMenuProvider>
                        {children}
                    </ContextMenuProvider>
                </PopupModalProvider>
            </UserThemeProvider>
        </AuthManagerProvider>
    );
}