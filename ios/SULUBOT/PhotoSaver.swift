import Photos
import UniformTypeIdentifiers

/// Puts a downloaded clip in the Photos app. It may only add: it can't see any other photo.
enum PhotoSaver {
    enum Outcome { case saved, notAllowed, failed }

    static func fits(_ file: URL) -> Bool {
        guard let type = UTType(filenameExtension: file.pathExtension) else { return false }
        return type.conforms(to: .movie) || type.conforms(to: .image)
    }

    static func save(_ file: URL) async -> Outcome {
        let allowed = await PHPhotoLibrary.requestAuthorization(for: .addOnly)
        guard allowed == .authorized || allowed == .limited else { return .notAllowed }
        let isVideo = UTType(filenameExtension: file.pathExtension)?.conforms(to: .movie) ?? true
        do {
            try await PHPhotoLibrary.shared().performChanges {
                PHAssetCreationRequest.forAsset().addResource(with: isVideo ? .video : .photo, fileURL: file, options: nil)
            }
            return .saved
        } catch {
            return .failed
        }
    }
}
