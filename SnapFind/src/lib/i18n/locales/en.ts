//! English catalog — source of truth for message keys.

import type { Catalog, MessageValue } from '../types';

export const en = {
  // Chrome / hub -----------------------------------------------------------------
  'app.title': 'SnapFind Settings',
  'app.shortName': 'SnapFind',
  'nav.backToHub': 'All settings',
  'hub.title': 'Settings',
  'hub.subtitle': 'Pick an option to configure it. Every option opens in this one window.',

  // Sections --------------------------------------------------------------------
  'section.general': 'General',
  'section.folders': 'Folders',
  'section.visual': 'Visual search',
  'section.meaning': 'Search by meaning',
  'section.faces': 'Face search',
  'section.indexing': 'Indexing',
  'section.language': 'Language & region',
  'section.about': 'About',
  'section.ai': 'AI ranking',
  'ai.desc': 'Cloud ranking for search results: embeddings and reranking through Jina.',

  // AI ranking details (the Jina settings panel) --------------------------------
  'ai.title': 'AI ranking',
  'ai.subtitle':
    'Semantic text and visual ranking with Jina AI. Off by default; turn on only if you are comfortable sending OCR text or thumbnails to Jina.',
  'ai.jinaKeyLabel': 'Jina API key',
  'ai.jinaKeyDesc':
    'Get one at jina.ai/api-dashboard/key-manager. The key is stored on this PC only and is never shown again after saving.',
  'ai.keySaved': 'Key saved',
  'ai.saveKey': 'Save key',
  'ai.replaceKey': 'Replace key',
  'ai.testConnection': 'Test connection',
  'ai.testing': 'Testing…',
  'ai.remove': 'Remove',
  'ai.rerankTitle': 'Re-rank the top results',
  'ai.rerankDesc':
    'Sends the query and the best candidates’ text to the Jina reranker for a second opinion. Uses the same text as the meaning index.',
  'ai.textModelLabel': 'Text embedding model',
  'ai.imageModelLabel': 'Image embedding model',
  'ai.rerankerModelLabel': 'Reranker model',
  'ai.indexTitle': 'Meaning index',
  'ai.indexStatus': '{text} text and {image} image vectors · {pending} pending · {failed} failed',
  'ai.noIndex': 'No index yet.',
  'ai.buildIndex': 'Build index',
  'ai.pauseIndex': 'Pause',
  'ai.resumeIndex': 'Resume',
  'ai.vectorsLocal':
    'Vectors are stored locally in the SnapFind database. Rebuilding re-sends the content for changed images only.',
  'ai.meaningUploadWarning':
    'The text read from your images is uploaded to Jina to build this index. Images themselves are not uploaded.',
  'ai.visualUploadWarning':
    'Small thumbnails of your images are uploaded to Jina to build the visual index.',
  'ai.rebuildIndex': 'Rebuild',
  'ai.indexProgress': 'Indexing {processed} of {total}…',
  'ai.testOk': 'Key works ({latency} ms).',
  'ai.testRejected': 'Key rejected: {message}',

  // Hub categories -------------------------------------------------------------
  'hub.group.search': 'Search & AI',
  'hub.group.library': 'Library',
  'hub.group.app': 'App',

  // Shared ----------------------------------------------------------------------
  'common.on': 'On',
  'common.off': 'Off',
  'common.unavailable': 'Not available in this build',
  'common.error': 'Something went wrong: {message}',
  'common.confirm': 'Remove?',
  'common.cancel': 'Cancel',
  'common.close': 'Close',

  // General ---------------------------------------------------------------------
  'general.shortcut.title': 'Keyboard shortcut',
  'general.shortcut.desc':
    'Opens SnapFind from anywhere. Checked against shortcuts other apps already use.',
  'general.shortcut.current': 'Current shortcut',
  'general.shortcut.keyLabel': 'Key',
  'general.shortcut.status.registered': 'Registered',
  'general.shortcut.status.conflict': 'Already used by another app',
  'general.shortcut.status.error': 'Could not register this shortcut',
  'general.start.title': 'Start with Windows',
  'general.start.desc': 'Starts in the tray when you sign in, ready for the shortcut.',

  // Folders ---------------------------------------------------------------------
  'folders.intro':
    'Images in these folders are indexed and watched for new ones. The name is what in:name searches; renaming or removing a folder takes its images out of the index.',
  'folders.count': { one: '{count} folder', other: '{count} folders' },
  'folders.images': { one: '{count} image', other: '{count} images' },
  'folders.imagesIndexed': {
    one: '{count} image indexed',
    other: '{count} images indexed',
  },
  'folders.summary': '{folders} · {images}',
  'folders.nameLabel': 'Search name',
  'folders.nameHint': 'Used by in:name searches',
  'folders.subfolders': 'Subfolders',
  'folders.open': 'Open in file manager',
  'folders.remove': 'Remove from index',
  'folders.add': 'Add folder',
  'folders.empty': 'No folders yet. Add one to start indexing.',

  // Model downloads (shared by Visual search / Search by meaning) ----------------
  'model.title': 'Model: {name}',
  'model.notInstalled':
    'Not installed. One-time {size} download from Hugging Face; nothing is uploaded.',
  'model.downloading': 'Downloading…',
  'model.installed': 'Installed. {size} on this PC.',
  'model.error': 'Download failed: {message}',
  'model.progress': '{done} of {total}',
  'model.download': 'Download',
  'model.retry': 'Retry',
  'model.cancel': 'Cancel',
  'model.remove': 'Remove',
  'model.source': '{name} · {license} · {source}',
  'model.unavailable': 'Model downloads are not available in this build.',

  // Visual search ---------------------------------------------------------------
  'visual.toggle.title': 'Search by what images look like',
  'visual.toggle.desc':
    'Finds “network diagram” or “bar chart” even when the image contains no such words. When this is on, image previews are uploaded to Jina to build the index.',
  'visual.gpu.title': 'Use the graphics card',
  'visual.gpu.desc':
    'Much faster visual indexing through DirectX 12. Falls back to the processor when no suitable GPU is found.',

  // Search by meaning -----------------------------------------------------------
  'meaning.toggle.title': 'Search the text in images by what it means',
  'meaning.toggle.desc':
    '“invoice” also finds “receipt” and “factura”; “sign in” finds “log on”. Works across 100+ languages. When this is on, the text read from your images is uploaded to Jina to build the index.',

  // Indexing --------------------------------------------------------------------
  'indexing.onedrive.title': 'Include OneDrive online-only files',
  'indexing.onedrive.desc':
    'Downloads cloud-only images so they can be read. They then take space on this PC until OneDrive frees it.',
  'indexing.workers.title': 'Parallel workers',
  'indexing.workers.desc':
    'How many images are read at once. More is faster but busier; this PC has {count} logical processors.',
  'indexing.workers.summary': {
    one: '{count} worker',
    other: '{count} workers',
  },
  'indexing.workers.increase': 'More workers',
  'indexing.workers.decrease': 'Fewer workers',
  'indexing.index.title': 'Index',
  'indexing.index.images': { one: '{count} image', other: '{count} images' },
  'indexing.index.withText': '{count} with text',
  'indexing.index.visual': '{count} visual',
  'indexing.index.byMeaning': '{count} by meaning',
  'indexing.index.unreadable': '{count} unreadable',
  'indexing.index.disk': '{size} on disk',
  'indexing.index.stats': '{images} · {withText} · {visual} · {byMeaning} · {unreadable} · {disk}',
  'indexing.index.reindex': 'Re-index now',
  'indexing.index.rebuild': 'Rebuild…',
  'indexing.index.lastRun': 'Last run {date}',
  'indexing.cache.title': 'Thumbnail cache',
  'indexing.cache.empty': 'Empty. Small previews are made as Command Palette searches need them.',
  'indexing.cache.desc': '{size} used by {files} previews',
  'indexing.cache.clear': 'Clear',

  // About -----------------------------------------------------------------------
  'about.title': 'About SnapFind',
  'about.desc':
    'Find any screenshot or image by the text in it or by what it looks like. Your images stay on this PC; the AI ranking options send text or previews to Jina only when you enable them.',
  'about.version': 'SnapFind {version}',
  'about.openData': 'Open data folder',
  'about.openLog': 'Open log',
  'about.localTitle': 'On this PC',
  'about.localDesc':
    'The SQLite database, extracted OCR text and the local search index live in a database file on this PC. Nothing is uploaded unless you turn on Jina ranking.',
  'about.licensesTitle': 'Open-source models',

  // Language & region -----------------------------------------------------------
  'language.title': 'Language & region',
  'language.desc':
    'Interface language, regional formats for dates, times and numbers, and text direction.',
  'language.ui': 'Interface language',
  'language.region': 'Region',
  'language.region.system': 'Match language',
  'language.direction': 'Text direction',
  'language.direction.ltr': 'Left to right',
  'language.direction.rtl': 'Right to left',
  'language.preview': 'Preview',
  'language.previewValue': '{count} · {date} · {size}',
  'language.ocr.title': 'OCR recognition languages',
  'language.ocr.desc':
    'Suggested for your interface language. SnapFind reads text in images with these languages; changes apply to new indexing.',

  // Appearance & header (theme and Settings are separate buttons) --------------
  'appearance.title': 'Appearance',
  'appearance.desc': 'Dark, light, or follow Windows.',
  'appearance.system': 'System',
  'appearance.light': 'Light',
  'appearance.dark': 'Dark',
  'header.settings': 'Settings',
  'header.theme.light': 'Light mode',
  'header.theme.dark': 'Dark mode',
  'header.theme.system': 'System theme',
  'header.theme.switchTo': 'Switch to {mode}',
  'header.groups': 'Photo groups',
  'header.faces': 'People',

  // Search with an image -------------------------------------------------------
  'search.withImage': 'Search with image',
  'search.withImageHint':
    'Pick a picture: SnapFind shows the exact match first, then look-alike photos.',
  'image.findSimilar': 'Find similar',
  'visual.image.title': 'Search with an image',
  'visual.image.desc':
    'Pick a picture and SnapFind shows the exact match plus look-alike photos, best first. The query image is uploaded to Jina once.',
  'visual.results.title': 'Photos like {name}',
  'visual.results.exact': 'Exact match',
  'visual.results.similar': '{percent}% similar',
  'visual.results.count.one': '{count} photo',
  'visual.results.count.other': '{count} photos',
  'visual.results.searched': '{count} photos compared',
  'visual.results.clear': 'Back to library',
  'visual.results.pickAnother': 'Pick another image',
  'visual.results.analysing': 'Analysing the image…',
  'visual.results.empty': 'No look-alike photos yet. Index more images for visual search.',
  'visual.results.unindexed': '{count} photos are not indexed for visual search yet.',

  // Visual photo groups --------------------------------------------------------
  'visual.groups.toggle.title': 'Group look-alike photos',
  'visual.groups.toggle.desc':
    'Collects photos that look the same (same person, same scene) into named folders. These folders exist only inside SnapFind — your files stay where they are.',
  'visual.groups.threshold.title': 'How alike photos must be',
  'visual.groups.threshold.desc': 'Higher means fewer, more certain groups. Currently {percent}%.',
  'visual.groups.manage': 'Manage photo groups',
  'visual.groups.manageHint': 'Name groups from the Photo groups button in the main window.',
  'groups.title': 'Photo groups',
  'groups.desc':
    'Virtual folders of look-alike photos. They exist only inside SnapFind; nothing on disk is moved or renamed.',
  'groups.rebuild': 'Group look-alike photos',
  'groups.rebuildHint':
    'Re-clusters the visual index and keeps the names you chose for existing folders.',
  'groups.rebuilding': 'Grouping…',
  'groups.new': 'New group',
  'groups.empty': 'No groups yet. Group look-alike photos, or create a group and add photos to it.',
  'groups.members.one': '{count} photo',
  'groups.members.other': '{count} photos',
  'groups.kind.visual': 'Grouped by look',
  'groups.kind.manual': 'Created by you',
  'groups.open': 'Open',
  'groups.rename': 'Rename',
  'groups.delete': 'Delete group',
  'groups.back': 'All groups',
  'groups.nameTitle': 'What should this folder be called?',
  'groups.nameDesc':
    'Pick a name like “Family”, “Passport photos” or a person’s name. It is stored on this PC and shown only inside SnapFind.',
  'groups.namePlaceholder': 'Folder name',
  'groups.nameSave': 'Save name',
  'groups.nameEmpty': 'Enter a name first.',
  'groups.renameTitle': 'Rename folder',
  'groups.nameThis': 'Name this folder',
  'groups.loading': 'Loading groups…',
  'groups.emptyMembers':
    'No photos in this group yet. Open any photo and add it under “Photo groups”.',
  'groups.removePhoto': 'Remove',
  'groups.noCover': 'No cover',
  'groups.deleteConfirm': 'Delete this group? The photos stay on disk.',
  'groups.report': 'Grouped {grouped} photos into {groups} folders; {skipped} left alone.',

  // Byte units (localized symbols; SI-style symbols stay as-is where natural) ----
  'unit.b': 'B',
  'unit.kb': 'KB',
  'unit.mb': 'MB',
  'unit.gb': 'GB',
  'unit.tb': 'TB',

  // Search modes, recent-search history, library selection & copying -----------
  'search.placeholder': 'Search text in images… (Ctrl+K)',
  'search.inputLabel': 'Search text in images',
  'search.clear': 'Clear search',
  'search.searching': 'Searching',
  'search.mode.label': 'Search in',
  'search.mode.all': 'Everything',
  'search.mode.text': 'Written text',
  'search.mode.filename': 'File name',
  'search.mode.visual': 'Visual',
  'search.mode.hint.all': 'Written text, file names and what the picture shows.',
  'search.mode.hint.text': 'Words read from inside the images.',
  'search.mode.hint.filename': 'File and folder names — works before any text has been read.',
  'search.mode.hint.visual': 'What the picture shows, described in words.',
  'search.recent.title': 'Recent searches',
  'search.recent.clear': 'Clear all',
  'search.recent.remove': 'Remove “{query}” from history',
  'search.clearHistory': 'Clear search history',

  'library.upload': 'Add photos',
  'library.uploading': 'Adding…',
  'library.uploadHint':
    'Pick photos to add. They stay where they are on disk — SnapFind only indexes them.',
  'library.selection.hint': 'Select photos to copy them to another folder.',
  'library.selection.count': {
    one: '{count} photo selected',
    other: '{count} photos selected',
  },
  'library.selection.selectOne': 'Select {name}',
  'library.selection.clear': 'Clear',
  'library.selection.selectAll': 'Select all',
  'library.loadMore': 'Load more',
  'library.loadingMore': 'Loading…',
  'library.import.chooseFolder': 'Choose a folder to index',
  'library.import.confirmTitle': 'Confirm Folder Import',
  'library.import.confirmAction': 'Import',
  'library.import.confirmText':
    'Import folder "{folder}"? This will add all supported images to your library and make them searchable.',
  'library.import.scanning': 'Scanning the folder…',
  'library.import.progress': 'Importing {processed} of {total}',
  'library.import.summary':
    'Import finished: {added} added · {duplicates} already in the library · {skipped} skipped',
  'library.import.empty': 'No supported images were found in that folder.',
  'library.import.errors': '{count} files could not be read',
  'library.import.addedHint':
    'New photos are in “All photos”, newest capture first — use the Folder filter to see just this import.',
  'library.import.dismiss': 'Hide import summary',

  'copy.title': 'Copy photos',
  'copy.desc': {
    one: 'Copies {count} original file to the folder you choose. The photos stay in SnapFind.',
    other: 'Copies {count} original files to the folder you choose. The photos stay in SnapFind.',
  },
  'copy.destination': 'Destination',
  'copy.noDestination': 'No folder chosen yet',
  'copy.chooseFolder': 'Choose folder',
  'copy.overwrite': 'Replace files with the same name',
  'copy.overwriteHint': 'Off: SnapFind adds “ (1)” to the name instead of replacing anything.',
  'copy.start': 'Copy',
  'copy.working': 'Copying…',
  'copy.cancel': 'Cancel',
  'copy.confirmTitle': 'This is a system folder',
  'copy.confirm.drive_root': 'You picked a drive root.',
  'copy.confirm.system_directory': 'You picked a system folder.',
  'copy.confirmBody':
    'Copying photos here can interfere with the operating system or need administrator rights. Copy anyway to “{path}”?',
  'copy.confirmYes': 'Copy anyway',
  'copy.done': 'Copy finished',
  'copy.summary': '{copied} copied · {failed} failed · {skipped} skipped',
  'copy.close': 'Done',
  'copy.renamed': 'saved as {name}',
  'copy.sourceChanged': 'the original changed while copying',
  'copy.reason.missing_photo': 'This photo is no longer in the library.',
  'copy.reason.missing_source': 'The original file could not be read.',
  'copy.reason.already_in_destination': 'Already in that folder.',
  'copy.reason.copy_failed': 'The copy failed.',
  'copy.reason.size_mismatch': 'The copy was incomplete.',
  'copy.partialFailures': 'Some photos could not be copied:',
  'copy.originalsIntact': 'Your originals were not moved or changed.',
  'copy.error': 'Copy failed: {message}',

  // Share via QR ---------------------------------------------------------------
  'share.title': 'Share',

  // Copy look-alike photos into per-group folders -------------------------------
  'visual.copyFolders': 'Copy into folders…',
  'groupcopy.title': 'Copy look-alike photos into folders',
  'groupcopy.desc':
    'The {count} matches are split into folders of look-alikes inside the folder you choose. Your originals stay where they are.',
  'groupcopy.planning': 'Grouping photos…',
  'groupcopy.planFailed': 'Could not group these photos: {message}',
  'groupcopy.preview': 'Folders that will be created',
  'groupcopy.photoCount': {
    one: '{count} photo',
    other: '{count} photos',
  },
  'groupcopy.threshold': 'Look-alike threshold {percent}% — change it in Settings.',
  'groupcopy.otherHint': 'Photos without a visual index entry wait here.',
  'groupcopy.start': 'Copy into folders',
  'groupcopy.working': 'Copying…',
  'groupcopy.done': 'Folders created',
  'groupcopy.summary': '{folders} folders · {copied} copied · {failed} failed',
  'groupcopy.error': 'Copy failed: {message}',
  'copy.reason.folder_failed': 'The folder could not be created.',

  // Photos on this PC (pendrive / any folder) ----------------------------------
  'library.allPhotos': 'All photos',
  'library.photoCount': {
    one: '{count} photo in the library',
    other: '{count} photos in the library',
  },
  'external.open': 'Photos on this PC',
  'external.openHint': 'Browse a pendrive, another drive or any folder without importing it.',
  'external.title': 'Photos on this PC',
  'external.desc':
    'Pick a drive or folder and SnapFind shows the photos there. Nothing is added to the library unless you ask.',
  'external.chooseFolder': 'Choose folder',
  'external.up': 'Up',
  'external.noFolder': 'No folder chosen yet',
  'external.total': '{count} photos here',
  'external.drivesPanel': 'Removable drives & free space',
  'external.addFolder': 'Add this folder to library',
  'external.addPhoto': 'Add to library',
  'external.searchPhoto': 'Search by this photo',
  'external.adding': 'Adding…',
  'external.loading': 'Reading folder…',
  'external.empty': 'No photos in this folder.',
  'external.error': 'Could not read this folder: {message}',
  'external.previewFailed': 'This photo cannot be previewed.',
  'external.showing': 'Showing the first {shown} of {total} photos.',
  'external.readOnly': 'Photos are read from the device — nothing is copied or changed.',
  'external.close': 'Close',
  'external.kind.drive': 'drive',
  'external.kind.removable': 'removable',
  'external.kind.pictures': 'pictures',
  'external.kind.desktop': 'desktop',
  'external.kind.downloads': 'downloads',
  'hub.group.search.desc': 'How SnapFind understands your photos and how it searches them.',
  'hub.group.library.desc': 'Where your photos come from and how they are indexed.',
  'hub.group.app.desc': 'Shortcuts, language, account and version information.',
  'hub.badge.cloud': 'Cloud',
  'hub.badge.local': 'On this PC',
  'hub.badge.optional': 'Optional',
  'ai.advancedModels': 'Advanced: choose the models',
  'ai.advancedModelsHint': 'Only change these if you know which model you want.',
  'settings.sharedToggle': 'This on/off switch also appears in Advanced — it is the same setting.',
  'settings.openAiRanking': 'Open Advanced',

  // Face search (local InsightFace buffalo_l) -----------------------------------
  'face.title': 'People & faces',
  'face.subtitle':
    'Find every photo of a person. SCRFD-10G and ArcFace from InsightFace buffalo_l run locally — nothing is uploaded.',
  'face.enable': 'Search photos by face',
  'face.disabledHint':
    'Face search is off. Turn it on to index the faces in your photos; you can delete the face index at any time.',
  'face.models.title': 'Face models',
  'face.models.desc': 'Two ONNX files, downloaded once and stored locally.',
  'face.models.size': '{size} download',
  'face.models.download': 'Download models',
  'face.models.downloading': 'Downloading…',
  'face.models.ready': 'Ready ✓',
  'face.models.installed': 'Installed — load to use',
  'face.models.loaded': 'Loaded ✓',
  'face.models.load': 'Load models',
  'face.models.unload': 'Unload',
  'face.models.loading': 'Loading…',
  'face.models.checking': 'Checking…',
  'face.modelsNeeded': 'Download the face models first — Settings → Face search.',
  'face.models.file.detector': 'SCRFD-10G — face detector',
  'face.models.file.recognizer': 'ArcFace R50 — face matching',
  'face.models.file.missing': 'Not downloaded',
  'face.engine.title': 'Model engine',
  'face.engine.desc':
    'Builds the ONNX sessions inside the app. Loading uses about 40 MB of memory; unloading frees it.',
  'face.engine.autoload':
    'Models already on this PC load automatically when SnapFind starts; you can load or unload them here.',
  'face.privacy':
    'Face templates stay in the local database on this PC. No photo or template is uploaded.',
  'face.threshold.hint': 'Lower = more matches, higher = stricter matching.',
  'face.models.license':
    'InsightFace buffalo_l uses SCRFD-10G and ArcFace R50. Review upstream model and dataset terms before commercial use.',
  'face.scan.title': 'Face index',
  'face.scan.progress': '{scanned} of {total} photos analysed',
  'face.scan.faces': '{count} faces found',
  'face.scan.pending': '{count} photos left',
  'face.scan.start': 'Analyse photos',
  'face.scan.stop': 'Stop',
  'face.scan.running': 'Working… {scanned} photos, {faces} faces this session.',
  'face.scan.idle': 'Analysis runs on this PC and can be stopped any time.',
  'face.scanDone': 'Face index updated.',
  'face.scanStopped': 'Stopped. You can continue later.',
  'face.indexDeleted': 'Face index deleted.',
  'face.people.title': 'People ({count})',
  'face.people.filter': 'Filter names',
  'face.people.empty': 'No people yet — analyse your photos first.',
  'face.people.loading': 'Loading…',
  'face.people.rebuild': 'Re-group',
  'face.people.unnamed': 'Unnamed person',
  'face.people.photos': '{count} photos',
  'face.people.back': '← All people',
  'face.people.nameLabel': 'Person name',
  'face.people.save': 'Save name',
  'face.people.delete': 'Delete person',
  'face.results.title': 'Photos of this person ({count})',
  'face.results.loading': 'Looking for the same face…',
  'face.results.clear': 'Clear',
  'face.results.empty': 'No other photos of this face yet.',
  'face.results.similarity': 'match {value}',
  'face.threshold.label': 'Same-person strictness',
  'face.threshold.apply': 'Re-group',
  'face.clear.button': 'Delete face index',
  'face.clear.confirm': 'Sure? Click again',
  'face.clear.desc': 'Faces, people and names are removed. Your photos are never touched.',
  'face.chips.title': 'Faces in this photo ({count})',
  'face.chips.search': 'Same person',
  'face.chips.alt': 'Face in this photo',

  // Pendrive / removable drives ---------------------------------------------------
  'pendrive.loading': 'Loading drives…',
  'pendrive.error': 'Failed to load drives: {message}',
  'pendrive.retry': 'Retry',
  'pendrive.refresh': 'Refresh',
  'pendrive.noDrives': 'No drives found',
  'pendrive.noRemovable': 'No removable drives found',
  'pendrive.allDrives': 'All drives',
  'pendrive.removableDrives': 'Removable drives',
  'pendrive.open': 'Open photos',
  'pendrive.removable': 'Removable',
  'pendrive.freeOf': 'free of {total}',
  'pendrive.import': 'Import',
  'pendrive.importFrom': 'Import photos from this drive',
  'pendrive.useForCopy': 'Use for copy',
  'pendrive.selected': 'Selected',
  'pendrive.selectAsDestination': 'Use this drive as copy destination',

  // Sign-in gate ---------------------------------------------------------------
  'auth.title': 'Welcome to SnapFind',
  'auth.subtitle': 'Sign in to use your account, or keep everything local without one.',
  'auth.signIn': 'Sign in',
  'auth.signUp': 'Create account',
  'auth.email': 'Email',
  'auth.password': 'Password',
  'auth.passwordHint': 'Use at least 8 characters.',
  'auth.submitSignIn': 'Sign in',
  'auth.submitSignUp': 'Create account',
  'auth.switchToSignUp': 'New here? Create an account',
  'auth.switchToSignIn': 'Already have an account? Sign in',
  'auth.localOnly': 'Use SnapFind without an account',
  'auth.localOnlyHint':
    'Local search works without signing in. You can add an account later in Settings → Account.',
  'auth.configMissingTitle': 'Cloud sign-in is not configured',
  'auth.configMissingDesc':
    'This build has no Supabase URL or anon key. You can still use SnapFind locally.',
  'auth.verifyTitle': 'Check your email',
  'auth.verifyDesc':
    'We sent a confirmation link to {email}. Open it, then come back and check again.',
  'auth.resend': 'Resend email',
  'auth.resending': 'Sending…',
  'auth.resent': 'Email sent. Check your inbox.',
  'auth.resendIn': 'Resend in {seconds}s',
  'auth.checkAgain': 'I confirmed — check again',
  'auth.checking': 'Checking…',
  'auth.stillUnconfirmed': 'Not confirmed yet. Open the link in your email and try again.',
  'auth.backToSignIn': 'Back to sign in',
  'auth.busy': 'Please wait…',
  'auth.offlineHint': 'No network? You can still use SnapFind locally.',
  'auth.error.invalid': 'Email or password is incorrect.',
  'auth.error.emailNotConfirmed': 'Confirm your email address first.',
  'auth.error.emailTaken': 'That email is already registered. Sign in instead.',
  'auth.error.rateLimited': 'Too many attempts. Wait a moment and try again.',
  'auth.error.weakPassword': 'Use a password with at least 8 characters.',
  'auth.error.network':
    'Could not reach the sign-in service. Check your connection or use SnapFind locally.',
  'auth.error.generic': 'Sign-in failed. Please try again.',
  'auth.error.emailInvalid': 'Enter a valid email address.',
  'auth.gateBooting': 'Starting SnapFind…',
  'auth.localBadge': 'Local mode',
  'auth.username': 'Username',
  'auth.localAccountTitle': 'Account on this device',
  'auth.localAccountDesc':
    'Works offline with just a username and password — no email or network needed.',
  'auth.error.usernameTaken': 'That username is already taken on this device.',
  'auth.error.invalidUsername': 'Use 3–32 letters, numbers, dots, dashes or underscores.',
  'auth.error.localInvalid': 'Incorrect username or password.',

  // Account settings -----------------------------------------------------------
  'account.title': 'Account',
  'account.subtitle': 'Your SnapFind account and local-only mode.',
  'account.signedInAs': 'Signed in as {email}',
  'account.signedInBadge': 'Signed in',
  'account.localOnly': 'Using SnapFind without an account',
  'account.localOnlyDesc':
    'Your library, OCR and local search work normally. Sign in when you want to use sharing or cloud features.',
  'account.signIn': 'Sign in or create an account',
  'account.signOut': 'Sign out',
  'account.configMissing':
    'Cloud sign-in is not configured in this build. SnapFind still works locally.',
  'account.status': 'Account status',

  // Advanced settings ----------------------------------------------------------
  'section.advanced': 'Advanced',
  'section.account': 'Account',
  'advanced.subtitle':
    'Optional cloud ranking and model management. Everything here is off by default; the rest of SnapFind works without it.',
  'advanced.cloudTitle': 'Optional cloud ranking (Jina)',
  'advanced.cloudDesc':
    'Add a Jina API key only if you want semantic or visual ranking. The key is stored on this PC and is never required for local search.',
  'advanced.cloudBadge': 'Optional',
  'advanced.jinaNote':
    'Cloud ranking sends OCR text or thumbnails to Jina only when you turn it on.',
  'advanced.modelsTitle': 'On-device models',
  'advanced.modelsDesc':
    'Download the visual-search and face-search models in one place. They stay on this PC; nothing is uploaded.',
  'advanced.openSetup': 'Open model setup',
  'advanced.modelsReady': '{installed} of {total} model groups installed',
  'advanced.resetTitle': 'Reset all settings',
  'advanced.resetDesc':
    'Restores the preferences on this page to their defaults. Your photos, folders, faces and index are not touched.',
  'advanced.resetButton': 'Reset settings',
  'search.filters.button': 'Filters',
  'search.filters.show': 'Show results',
  'hub.group.advanced': 'Advanced options',
  'hub.group.advanced.desc': 'Optional cloud ranking and on-device model downloads.',

  // First-run model setup ------------------------------------------------------
  'setup.title': 'Set up on-device models',
  'setup.subtitle':
    'Download the models that power visual and face search. They are stored on this PC and nothing is uploaded.',
  'setup.clipTitle': 'Visual search (CLIP)',
  'setup.clipDesc': 'Finds images by what they look like.',
  'setup.embeddingTitle': 'Search by meaning (EmbeddingGemma)',
  'setup.embeddingDesc': 'Finds text by meaning across languages.',
  'setup.faceTitle': 'Face search (InsightFace)',
  'setup.faceDesc': 'Groups photos of the same person locally.',
  'setup.installed': 'Installed',
  'setup.notInstalled': 'Not downloaded',
  'setup.unavailable': 'Not available in this build',
  'setup.downloading': 'Downloading…',
  'setup.error': 'Download failed: {message}',
  'setup.downloadAll': 'Download all',
  'setup.downloadingAll': 'Downloading…',
  'setup.skip': 'Skip for now',
  'setup.done': 'Done',
  'setup.close': 'Close',
  'setup.allDone': 'All available models are installed.',
  'setup.localNote':
    'One-time download. The models stay on this PC; no photos or text are uploaded.',
  'setup.manageHint': 'You can open this again from Settings → Advanced.',
  'setup.faceFiles': '{detector} + {recognizer}',
  'setup.totalSize': '{size} total',
  'setup.failed': 'Some downloads failed. You can retry or skip.',

  // QR photo-sharing (SnapFind-to-SnapFind via the AlterSend sidecar) ----------
  'qr.title': 'Share via QR',
  'qr.intro':
    'Share photos with another SnapFind device nearby: host a session and scan its code, or join one.',
  'qr.start': 'Start sharing',
  'qr.stop': 'Stop sharing',
  'qr.shareSelected': 'Share selected',
  'qr.selectFiles': 'Select files',
  'qr.filesReady': { one: '{count} file ready to share', other: '{count} files ready to share' },
  'qr.codeAlt': 'Join QR code',
  'qr.copied': 'Copied',
  'qr.copy': 'Copy',
  'qr.join': 'Join',
  'qr.scan': 'Scan QR',
  'qr.codeLabel': 'Share code',
  'qr.codePlaceholder': 'Paste the 64-character code',
  'qr.invalidCode': 'Enter the full 64-character code.',
  'qr.incoming': 'Incoming files',
  'qr.selectAll': 'Select all',
  'qr.clear': 'Clear',
  'qr.downloadSelected': 'Download selected ({count})',
  'qr.chooseFolder': 'Choose folder',
  'qr.progress': 'Download progress',
  'qr.downloaded': { one: '{count} file downloaded', other: '{count} files downloaded' },
  'qr.noFiles': 'No files shared yet.',
  'qr.scanHint': 'No code found — point the camera at a QR code.',
  'qr.cameraUnavailable': 'Camera unavailable. Enter the code manually.',
} satisfies Catalog;

export type MessageKey = keyof typeof en;

/**
 * Every other catalog must cover exactly these keys. Plain messages stay plain
 * strings; plural messages accept the full set of LDML plural categories (Arabic
 * needs `zero/two/few/many`, English only `one/other`).
 */
export type TypedCatalog = {
  [K in MessageKey]: (typeof en)[K] extends string ? string : MessageValue;
};
