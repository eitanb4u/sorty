import type { SortRules } from "../lib/api";

/** Development only: a copy of the default rules for the browser mock. */
export const defaultRules: SortRules = {
  categories: [
    { id: "images", name: "Images", folderName: "Images", extensions: ["jpg", "png"], mascot: "bloom", color: "", enabled: true },
    { id: "pdfs", name: "PDFs", folderName: "PDFs", extensions: ["pdf"], mascot: "ember", color: "", enabled: true },
    { id: "documents", name: "Documents", folderName: "Documents", extensions: ["docx"], mascot: "sprout", color: "", enabled: true },
    { id: "videos", name: "Videos", folderName: "Videos", extensions: ["mp4"], mascot: "wave", color: "", enabled: true },
    { id: "audio", name: "Audio", folderName: "Audio", extensions: ["mp3"], mascot: "echo", color: "", enabled: true },
    { id: "archives", name: "Archives", folderName: "Archives", extensions: ["zip"], mascot: "pebble", color: "", enabled: true },
    { id: "installers", name: "Installers", folderName: "Installers", extensions: ["exe"], mascot: "mint", color: "", enabled: true },
    { id: "code", name: "Code", folderName: "Code", extensions: ["py"], mascot: "pixel", color: "", enabled: true },
  ],
  unknownMode: "moveToOther",
  disabledCategoryMode: "moveToOther",
  otherFolderName: "Other",
  subfolderMode: "moveToExisting",
  existingFoldersName: "Existing Folders",
  skipHidden: true,
  ignoredExtensions: ["crdownload"],
};
