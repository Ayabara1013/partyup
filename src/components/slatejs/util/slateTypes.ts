import { BaseEditor, Descendant } from "slate";
import { ReactEditor } from "slate-react";

export type BadgeElementData = {
    type: "badge";
    featureType?: string;
    label?: string;
    value?: string; // what getEditorStringValue writes for this badge, e.g. <@userId>
    image?: string; // a custom emote's picture (featureType "emote", value <:name:id>; fableUpdates2 task 69)
    children: Descendant[];
};

export type DefaultElementData = {
    type: "paragraph";
    children: Descendant[];
};

export type CustomElement = BadgeElementData | DefaultElementData;

export type CustomText = {
    text: string;
};

declare module "slate" {
    interface CustomTypes {
        Editor: BaseEditor & ReactEditor;
        Element: CustomElement;
        Text: CustomText;
    }
}