# SnapFind Comprehensive Bug Fixes & Improvements Plan

## Overview
This plan addresses all reported issues: import folder bugs, performance improvements, face search auto-load, AI ranking toggle fixes, multiple window prevention, settings icon update, search history clear, and photo management features verification.

---

## Current State Analysis

### ✅ Already Implemented (Working)
- **Photo upload + search by photo**: `importFiles` command + `searchByImage` visual search
- **All Photos view**: Library grid in `App.tsx` with `ImageGrid`
- **Copy photos to folder**: `CopyPhotosDialog` with `copy_images` command
- **Pendrive/external drive browsing**: `ExternalBrowser` + `PendriveBrowser`
- **Search history clear**: `clearRecent` in search state + clear button in `SearchBar`
- **Face search**: YuNet + SFace models with download/load in `FaceSearchWindow`
- **Settings window**: Single window with hash routing (`SettingsWindowHost`)

### 🔴 Issues to Fix

| Issue | Location | Root Cause |
|-------|----------|------------|
| Import folder not working | `src-tauri/src/commands/images.rs` | May fail silently, no error feedback |
| Multiple windows opening | `src/tauri/settings-windows.ts` | Race condition in `openSettingsWindow` |
| AI ranking toggles going off-screen | `src/components/settings/JinaRankingSettings.tsx` | ToggleSwitch track width issue |
| Settings icon (Gear) | `src/components/ui/icons.tsx` | User wants different icon |
| Face model auto-load on startup | `src/state/faces.ts` | `autoLoadFaceEngine` exists but may not trigger correctly |
| Performance | Various | Large image decoding, missing memoization |
| Search bar clear history UX | `src/components/search/SearchBar.tsx` | Clear all button only shows when dropdown open |

---

## Task Breakdown

### Phase 1: Critical Bug Fixes

#### 1.1 Fix Import Folder Command (Silent Failure)
**Files:** `src-tauri/src/commands/images.rs`, `src/hooks/use-images.ts`, `src/components/library/ImportStatus.tsx`
- **Root cause**: Progress events may not fire, or error handling swallows exceptions
- Add detailed error logging and user-facing error messages via `setLibraryError`
- Ensure progress events fire correctly for UI feedback (`ImportStatus` component)
- Handle permission errors gracefully with toast notification
- Test with various folder structures (nested, symlinks, hidden files)
- Verify `emit_progress` calls in `import_folder_blocking` execute properly

#### 1.2 Fix Multiple Settings Windows
**Files:** `src/tauri/settings-windows.ts`
- Add mutex/lock to prevent race condition when opening settings
- Ensure `getAllWebviewWindows` check is atomic with window creation
- Add proper focus handling for existing windows

#### 1.3 Fix AI Ranking Toggle Layout
**Files:** `src/components/settings/controls/ToggleSwitch.tsx`, `src/components/settings/JinaRankingSettings.tsx`
- ToggleSwitch track width (44px) should prevent knob from going off-screen
- Verify `w-11` (44px) with `translate-x-5` (20px) + `w-4` (16px) = 36px max, fits in 44px
- Check RTL layout

### Phase 2: Face Search Improvements

#### 2.1 Auto-load Face Models on Startup
**Files:** `src/state/faces.ts`, `src/App.tsx`
- Verify `autoLoadFaceEngine()` is called in `App.tsx` useEffect
- Ensure it only loads when `enabled=true` AND models are on disk
- Add visual indicator in FaceSearchWindow when models auto-loaded

#### 2.2 Face Search Settings Enhancement
**Files:** `src/components/settings/windows/FaceSearchWindow.tsx`
- Show "Models auto-loaded at startup" status when applicable
- Add explicit "Load Models" button for manual control
- Improve download progress UX

### Phase 3: Settings Icon & UX

#### 3.1 Settings Icon
**Decision:** Keep current `GearIcon` (user confirmed)
**Files:** `src/components/ui/icons.tsx` - no changes needed

#### 3.2 Search History Clear UX
**Files:** `src/components/search/SearchBar.tsx`
- Show "Clear all" button persistently when history exists (not just in dropdown)
- Add keyboard shortcut hint (Ctrl+Shift+Delete)

### Phase 4: Performance Optimizations

#### 4.1 Image Loading Performance
**Files:** `src/components/image-grid/ImageGrid.tsx`, `src-tauri/src/commands/images.rs`
- Add `React.memo` to `ImageGrid` items
- Implement virtual scrolling for large libraries
- Optimize thumbnail generation (already async, verify batching)

#### 4.2 Search Performance
**Files:** `src/state/search.ts`, `src-tauri/src/db/search.rs`
- Add debouncing verification (already 300ms in use-search)
- Ensure FTS5 indexes are optimal
- Cache frequent queries

#### 4.3 Face Scan Performance
**Files:** `src/state/faces.ts`, `src-tauri/src/commands/faces.rs`
- Verify `SCAN_WORKERS=2` is optimal
- Check ONNX session reuse (already implemented)

### Phase 5: Verification & Testing

#### 5.1 Test All Photo Management Features
- [ ] Photo upload → appears in library
- [ ] Search by photo (visual) → returns similar images
- [ ] All Photos view → shows all indexed images
- [ ] Copy photos → select destination (C:\, pendrive, any folder) → copies originals
- [ ] View pendrive photos → ExternalBrowser shows images without import
- [ ] Clear search history → removes all recent searches
- [ ] Cross button in search bar → clears current query

#### 5.2 Run Test Suite
```bash
cd SnapFind && npm run test && cd src-tauri && cargo test
```

#### 5.3 Lint & Typecheck
```bash
cd SnapFind && npm run lint && npm run typecheck && cd src-tauri && cargo fmt --check && cargo check
```

---

## Open Questions for User - **RESOLVED**

1. ✅ **Settings Icon Preference**: Keep current Gear icon (user confirmed)
2. ✅ **Import Folder Error**: Silent failure - nothing happens after folder selection
3. **Multiple Windows**: Does this happen from tray menu, header cog, or both?
4. **Performance Targets**: Any specific metrics? (e.g., "library with 10k photos should load in <2s")
5. **Face Model Auto-load**: Should it auto-load even when feature is OFF (pre-load for instant enable)?

---

## Dependencies & Risks

| Task | Depends On | Risk |
|------|------------|------|
| Fix import folder | None | Low - isolated command |
| Fix multiple windows | None | Medium - window management race conditions |
| ToggleSwitch fix | None | Low - pure CSS/layout |
| Face auto-load | FaceSearchWindow | Low - existing function |
| Performance | All above | Medium - requires profiling |

---

## Success Criteria

1. ✅ Import folder works reliably with progress feedback
2. ✅ Only ONE settings window ever opens
3. ✅ AI ranking toggles stay within card boundaries
4. ✅ Settings icon matches user preference
5. ✅ Face models auto-load at startup when enabled
6. ✅ Search history clear accessible without opening dropdown
7. ✅ All photo management features verified working
8. ✅ All tests pass, no lint/type errors
9. ✅ Performance acceptable for 10k+ photo libraries

---

## Implementation Order

1. **Critical bugs first**: Import folder, multiple windows
2. **UX fixes**: ToggleSwitch, settings icon, search clear
3. **Face search**: Auto-load enhancement
4. **Performance**: Profiling-guided optimizations
5. **Verification**: Full feature testing