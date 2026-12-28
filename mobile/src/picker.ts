import { Platform } from 'react-native'
import * as DocumentPicker from 'expo-document-picker'
import * as ImagePicker from 'expo-image-picker'
import { File, Paths } from 'expo-file-system'
import type { PickedFile } from './types'
import { FIXTURE_NAME } from './demo'
import { isDemo } from './client'

export const MAX_BYTES = 25 * 1024 * 1024
function safeName(name: string) {
  return name.replace(/[\u0000-\u001f/\\]/g, '_').slice(0, 255) || 'evidence'
}
function nativeSize(uri: string, fallback: number | undefined) {
  return fallback ?? new File(uri).size ?? 0
}
export function release(file: PickedFile | null) {
  // Delete only the app-private temporary picker copy; never a source file.
  if (!file || file.synthetic || Platform.OS === 'web' || !file.uri) return
  const prefix = Paths.cache.uri.replace(/\/$/, '') + '/'
  if (file.uri.startsWith(prefix) && !file.uri.includes('/../') && !file.uri.includes('%2e'))
    try {
      const f = new File(file.uri)
      if (f.exists) f.delete()
    } catch {
      /* OS may already have evicted the cache */
    }
}
export function validatePicked(file: PickedFile) {
  if (!Number.isSafeInteger(file.size) || file.size <= 0) {
    release(file)
    throw Error('Choose a non-empty file with a known size.')
  }
  if (file.size > MAX_BYTES) {
    release(file)
    throw Error('File exceeds the 25 MiB preview limit.')
  }
  return file
}
export async function pickDocument(): Promise<PickedFile | null> {
  if (isDemo) return { name: FIXTURE_NAME, mimeType: 'text/csv', size: 36, synthetic: true }
  const r = await DocumentPicker.getDocumentAsync({
    multiple: false,
    copyToCacheDirectory: true,
    base64: false,
  })
  if (r.canceled) return null
  const a = r.assets[0]
  if (!a) return null
  return validatePicked({
    name: safeName(a.name),
    mimeType: a.mimeType || 'application/octet-stream',
    size: Platform.OS === 'web' ? (a.file?.size ?? a.size ?? 0) : nativeSize(a.uri, a.size),
    uri: a.uri,
    webFile: a.file,
  })
}
export async function pickCamera(): Promise<PickedFile | null> {
  if (isDemo)
    return { name: 'synthetic-camera-capture.jpg', mimeType: 'image/jpeg', size: 36, synthetic: true }
  if (Platform.OS === 'web')
    throw Error('The native camera flow requires iOS or Android. Use a synthetic test file here.')
  const permission = await ImagePicker.requestCameraPermissionsAsync()
  if (!permission.granted) throw Error('Camera permission was not granted.')
  const r = await ImagePicker.launchCameraAsync({
    mediaTypes: ['images'],
    allowsEditing: false,
    quality: 1,
    exif: false,
  })
  if (r.canceled) return null
  const a = r.assets[0]
  if (!a) return null
  return validatePicked({
    uri: a.uri,
    name: safeName(a.fileName ?? 'capture.jpg'),
    mimeType: a.mimeType ?? 'image/jpeg',
    size: nativeSize(a.uri, a.fileSize),
  })
}
