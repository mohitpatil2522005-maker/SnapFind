//! Visual image search, virtual groups and local face search.

import { invoke } from '@tauri-apps/api/core';
import type {
  FaceBox,
  FaceMatch,
  FaceModelsStatus,
  FaceOverview,
  FacePerson,
  FaceStatus,
  GroupImage,
  GroupMember,
  GroupingReport,
  ImageRecord,
  NewFace,
  PeopleReport,
  VisualGroup,
  VisualSearchResponse,
} from '@/lib/db/types';

// ---------------------------------------------------------------------------
// Visual model: search with an image + virtual photo groups
// ---------------------------------------------------------------------------

/** Search the library with an image from disk (exact + look-alike matches). */
export function searchByImage(path: string, limit?: number): Promise<VisualSearchResponse> {
  return invoke<VisualSearchResponse>('search_by_image', { path, limit: limit ?? null });
}

/** Re-use an imported image's stored visual vector ("Find similar"). */
export function searchSimilarImages(
  imageId: string,
  limit?: number,
): Promise<VisualSearchResponse> {
  return invoke<VisualSearchResponse>('search_similar_images', {
    imageId,
    limit: limit ?? null,
  });
}

export function getImageGroups(): Promise<VisualGroup[]> {
  return invoke<VisualGroup[]>('get_image_groups');
}

export function getGroupMembers(groupId: string): Promise<GroupMember[]> {
  return invoke<GroupMember[]>('get_group_members', { groupId });
}

export function getGroupImages(groupId: string): Promise<GroupImage[]> {
  return invoke<GroupImage[]>('get_group_images', { groupId });
}

export function getImageGroupsForImage(imageId: string): Promise<VisualGroup[]> {
  return invoke<VisualGroup[]>('get_image_groups_for_image', { imageId });
}

export function rebuildImageGroups(): Promise<GroupingReport> {
  return invoke<GroupingReport>('rebuild_image_groups');
}

export function createImageGroup(name: string): Promise<VisualGroup> {
  return invoke<VisualGroup>('create_image_group', { name });
}

export function renameImageGroup(groupId: string, name: string): Promise<VisualGroup> {
  return invoke<VisualGroup>('rename_image_group', { groupId, name });
}

export function deleteImageGroup(groupId: string): Promise<void> {
  return invoke('delete_image_group', { groupId });
}

export function addImageToGroup(groupId: string, imageId: string): Promise<void> {
  return invoke('add_image_to_group', { groupId, imageId });
}

export function removeImageFromGroup(groupId: string, imageId: string): Promise<void> {
  return invoke('remove_image_from_group', { groupId, imageId });
}

// ---------------------------------------------------------------------------
// Face search (local InsightFace buffalo_l)
// ---------------------------------------------------------------------------

/** Are the ONNX model files already on disk? */
export function faceModelsStatus(): Promise<FaceModelsStatus> {
  return invoke<FaceModelsStatus>('face_models_status');
}

/** Download the InsightFace buffalo_l detector and recognizer. */
export function downloadFaceModels(): Promise<FaceModelsStatus> {
  return invoke<FaceModelsStatus>('download_face_models');
}

/** Raw ONNX bytes for ONNX Runtime Web. */
export function readFaceModel(kind: 'detector' | 'recognizer'): Promise<ArrayBuffer> {
  return invoke<ArrayBuffer>('read_face_model', { kind });
}

export function getFaceStatus(): Promise<FaceStatus> {
  return invoke<FaceStatus>('get_face_status');
}

export function setFaceSearchEnabled(enabled: boolean): Promise<FaceStatus> {
  return invoke<FaceStatus>('set_face_search_enabled', { enabled });
}

/** Photos that have never been analysed, so the indexer can chew through them. */
export function listImagesForFaceScan(limit = 24): Promise<ImageRecord[]> {
  return invoke<ImageRecord[]>('list_images_for_face_scan', { limit });
}

/**
 * Downscaled (long edge ≤ 1024 px) JPEG of one photo, as a data URL.
 *
 * The scanner deliberately does not use `getImageDataUrl`: a full phone photo
 * is 10–40 MB once base64-encoded, and decoding it for every photo dominated
 * indexing time.
 */
export function getFaceScanSource(imageId: string): Promise<string> {
  return invoke<string>('get_face_scan_source', { id: imageId });
}

/** Store the faces the webview found in one photo (replaces older results). */
export function saveFaceScan(imageId: string, faces: NewFace[]): Promise<string[]> {
  return invoke<string[]>('save_face_scan', { imageId, faces });
}

export function getImageFaces(imageId: string): Promise<FaceBox[]> {
  return invoke<FaceBox[]>('get_image_faces', { imageId });
}

export function listFaceOverview(limit = 40, offset = 0): Promise<FaceOverview[]> {
  return invoke<FaceOverview[]>('list_face_overview', { limit, offset });
}

/** Photos of the same person, by descriptor. */
export function searchByFace(
  embedding: number[],
  threshold?: number,
  limit = 60,
): Promise<FaceMatch[]> {
  return invoke<FaceMatch[]>('search_by_face', { embedding, threshold, limit });
}

/** Photos of the same person, by a face already in the index. */
export function searchByFaceId(
  faceId: string,
  threshold?: number,
  limit = 60,
): Promise<FaceMatch[]> {
  return invoke<FaceMatch[]>('search_by_face_id', { faceId, threshold, limit });
}

export function rebuildFacePeople(): Promise<PeopleReport> {
  return invoke<PeopleReport>('rebuild_face_people');
}

export function listFacePeople(): Promise<FacePerson[]> {
  return invoke<FacePerson[]>('list_face_people');
}

export function getFacePersonImages(
  personId: string,
  limit = 60,
  offset = 0,
): Promise<ImageRecord[]> {
  return invoke<ImageRecord[]>('get_face_person_images', { personId, limit, offset });
}

export function renameFacePerson(personId: string, name: string): Promise<void> {
  return invoke<void>('rename_face_person', { personId, name });
}

export function deleteFacePerson(personId: string): Promise<void> {
  return invoke<void>('delete_face_person', { personId });
}

/** Delete every face template and person. Library photos stay untouched. */
export function clearFaceIndex(): Promise<FaceStatus> {
  return invoke<FaceStatus>('clear_face_index');
}
