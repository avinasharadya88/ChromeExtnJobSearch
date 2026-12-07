//
//  ExtensionInstaller.swift
//  ChromeExtn
//

import AppKit
import Combine
import Foundation
import UniformTypeIdentifiers

@MainActor
final class ExtensionInstaller: ObservableObject {
    @Published var installedURL: URL?
    @Published var hasLocalProfile: Bool = false
    @Published var bundledAvailable: Bool = false
    @Published var statusMessage: String = "Ready to install the Chrome extension."
    @Published var isError: Bool = false

    private let defaultsPathKey = "installedExtensionPath"
    private let skippedEntries: Set<String> = ["tests", "scripts", "package.json", ".DS_Store"]

    init() {
        refreshState()
    }

    var bundledExtensionURL: URL? {
        Bundle.main.resourceURL?.appendingPathComponent("Extension", isDirectory: true)
    }

    var defaultInstallURL: URL {
        let appSupport = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
            ?? FileManager.default.temporaryDirectory
        return appSupport
            .appendingPathComponent("ChromeExtn", isDirectory: true)
            .appendingPathComponent("Extension", isDirectory: true)
    }

    func refreshState() {
        if let bundled = bundledExtensionURL {
            bundledAvailable = FileManager.default.fileExists(atPath: bundled.appendingPathComponent("manifest.json").path)
        } else {
            bundledAvailable = false
        }

        if let savedPath = UserDefaults.standard.string(forKey: defaultsPathKey) {
            let candidate = URL(fileURLWithPath: savedPath, isDirectory: true)
            if FileManager.default.fileExists(atPath: candidate.appendingPathComponent("manifest.json").path) {
                installedURL = candidate
            }
        }

        if installedURL == nil {
            let def = defaultInstallURL
            if FileManager.default.fileExists(atPath: def.appendingPathComponent("manifest.json").path) {
                installedURL = def
            }
        }

        updateProfileStatus()
    }

    private func updateProfileStatus() {
        guard let installedURL else {
            hasLocalProfile = false
            return
        }
        let localProfile = installedURL
            .appendingPathComponent("profile", isDirectory: true)
            .appendingPathComponent("candidate-profile.local.json")
        hasLocalProfile = FileManager.default.fileExists(atPath: localProfile.path)
    }

    func installToDefaultLocation() {
        installExtension(to: installedURL ?? defaultInstallURL)
    }

    func chooseFolderAndInstall() {
        let panel = NSOpenPanel()
        panel.title = "Choose Destination Folder for Chrome Extension"
        panel.message = "Select a folder where 'HumanResumeExtension' will be placed for Chrome Load Unpacked."
        panel.canChooseFiles = false
        panel.canChooseDirectories = true
        panel.canCreateDirectories = true
        panel.allowsMultipleSelection = false

        if panel.runModal() == .OK, let folder = panel.url {
            let target = folder.appendingPathComponent("HumanResumeExtension", isDirectory: true)
            installExtension(to: target)
        }
    }

    func installExtension(to destination: URL) {
        guard let source = bundledExtensionURL, bundledAvailable else {
            setStatus("Bundled Extension folder not found inside ChromeExtn.app Resources.", error: true)
            return
        }

        do {
            try copyExtensionBundle(from: source, to: destination)
            UserDefaults.standard.set(destination.path, forKey: defaultsPathKey)
            installedURL = destination
            updateProfileStatus()
            setStatus("Extension installed at \(destination.path). Ready to load in Chrome.", error: false)
        } catch {
            setStatus("Install failed: \(error.localizedDescription)", error: true)
        }
    }

    func importLocalProfile() {
        let panel = NSOpenPanel()
        panel.title = "Import candidate-profile.md or JSON"
        panel.message = "Select your human-resume candidate-profile.md or JSON file. It is copied locally and never committed to git."
        panel.canChooseFiles = true
        panel.canChooseDirectories = false
        panel.allowsMultipleSelection = false
        var types: [UTType] = [.json, .plainText]
        if let mdType = UTType(filenameExtension: "md") {
            types.append(mdType)
        }
        panel.allowedContentTypes = types

        guard panel.runModal() == .OK, let fileURL = panel.url else { return }

        if installedURL == nil {
            installToDefaultLocation()
        }
        guard let targetExt = installedURL else {
            setStatus("Install the extension folder first before importing a profile.", error: true)
            return
        }

        do {
            let rawText = try String(contentsOf: fileURL, encoding: .utf8)
            let profileDir = targetExt.appendingPathComponent("profile", isDirectory: true)
            try FileManager.default.createDirectory(at: profileDir, withIntermediateDirectories: true)

            let jsonDestination = profileDir.appendingPathComponent("candidate-profile.local.json")
            if fileURL.pathExtension.lowercased() == "json" || rawText.trimmingCharacters(in: .whitespacesAndNewlines).hasPrefix("{") {
                let data = Data(rawText.utf8)
                _ = try JSONSerialization.jsonObject(with: data)
                try data.write(to: jsonDestination, options: .atomic)
            } else {
                let jsonData = try CandidateProfileMarkdownConverter.convertToJSONData(markdown: rawText)
                try jsonData.write(to: jsonDestination, options: .atomic)
            }

            updateProfileStatus()
            setStatus("Imported local profile from \(fileURL.lastPathComponent).", error: false)
        } catch {
            setStatus("Profile import failed: \(error.localizedDescription)", error: true)
        }
    }

    func copyInstalledPath() {
        guard let url = installedURL else { return }
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(url.path, forType: .string)
        setStatus("Copied extension path to clipboard.", error: false)
    }

    func revealInFinder() {
        guard let url = installedURL else { return }
        NSWorkspace.shared.activateFileViewerSelecting([url])
    }

    func openGoogleChromeAndCopyURL() {
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(ExtensionMetadata.chromeExtensionsURL, forType: .string)

        if let chromeAppURL = NSWorkspace.shared.urlForApplication(withBundleIdentifier: "com.google.Chrome") {
            let config = NSWorkspace.OpenConfiguration()
            Task { @MainActor [weak self] in
                guard let self else { return }
                do {
                    _ = try await NSWorkspace.shared.openApplication(at: chromeAppURL, configuration: config)
                    self.setStatus("Opened Google Chrome and copied chrome://extensions to clipboard.", error: false)
                } catch {
                    self.setStatus("Copied chrome://extensions. Launch Chrome manually (\(error.localizedDescription)).", error: true)
                }
            }
        } else {
            setStatus("Google Chrome not found in Applications. Copied chrome://extensions to clipboard.", error: true)
        }
    }

    private func copyExtensionBundle(from source: URL, to destination: URL) throws {
        let fm = FileManager.default
        let existingLocalProfile = destination
            .appendingPathComponent("profile", isDirectory: true)
            .appendingPathComponent("candidate-profile.local.json")
        let preservedProfileData = try? Data(contentsOf: existingLocalProfile)

        if fm.fileExists(atPath: destination.path) {
            try fm.removeItem(at: destination)
        }
        try fm.createDirectory(at: destination, withIntermediateDirectories: true)

        let items = try fm.contentsOfDirectory(at: source, includingPropertiesForKeys: nil)
        for item in items {
            if skippedEntries.contains(item.lastPathComponent) {
                continue
            }
            let targetItem = destination.appendingPathComponent(item.lastPathComponent)
            try fm.copyItem(at: item, to: targetItem)
        }

        if let preservedProfileData {
            let destProfile = destination
                .appendingPathComponent("profile", isDirectory: true)
                .appendingPathComponent("candidate-profile.local.json")
            if !fm.fileExists(atPath: destProfile.path) {
                try preservedProfileData.write(to: destProfile, options: .atomic)
            }
        }
    }

    private func setStatus(_ message: String, error: Bool) {
        statusMessage = message
        isError = error
    }
}

enum CandidateProfileMarkdownConverter {
    static func convertToJSONData(markdown: String) throws -> Data {
        let lines = markdown.components(separatedBy: .newlines)
        var sections: [String: [String]] = [:]
        var current = "_preamble"
        sections[current] = []

        for line in lines {
            if line.hasPrefix("## ") {
                current = String(line.dropFirst(3)).trimmingCharacters(in: .whitespaces)
                sections[current, default: []] = []
            } else {
                sections[current, default: []].append(line)
            }
        }

        func sectionLines(_ keyword: String) -> [String] {
            for (title, content) in sections where title.lowercased().contains(keyword) {
                return content
            }
            return []
        }

        func stripBold(_ s: String) -> String {
            s.replacingOccurrences(of: "**", with: "").trimmingCharacters(in: .whitespacesAndNewlines)
        }

        var contact: [String: String] = [:]
        for line in sectionLines("contact") {
            guard line.trimmingCharacters(in: .whitespaces).hasPrefix("- **"),
                  let colonRange = line.range(of: ":**") else { continue }
            let keyPart = line[line.index(line.startIndex, offsetBy: 4)..<colonRange.lowerBound].lowercased()
            let val = line[colonRange.upperBound...].trimmingCharacters(in: .whitespaces)
            if keyPart.contains("name") { contact["name"] = val }
            else if keyPart.contains("target") || keyPart.contains("headline") { contact["headline"] = val }
            else if keyPart.contains("domain") { contact["domainFocus"] = val }
            else if keyPart.contains("location") { contact["location"] = val }
            else if keyPart.contains("phone") { contact["phone"] = val }
            else if keyPart.contains("email") { contact["email"] = val }
            else if keyPart.contains("linkedin") { contact["linkedin"] = val }
            else if keyPart.contains("github") { contact["github"] = val }
        }

        let summary = sectionLines("summary")
            .map { $0.trimmingCharacters(in: .whitespaces) }
            .filter { !$0.isEmpty && $0 != "---" }
            .joined(separator: " ")

        func parseBullets(_ lines: [String]) -> [String] {
            lines.compactMap { line in
                let trimmed = line.trimmingCharacters(in: .whitespaces)
                guard trimmed.hasPrefix("- ") else { return nil }
                return stripBold(String(trimmed.dropFirst(2)))
            }
        }

        var coreExpertise: [String: [String]] = [:]
        for line in sectionLines("core expertise") {
            let trimmed = line.trimmingCharacters(in: .whitespaces)
            guard trimmed.hasPrefix("- **"), let colonRange = trimmed.range(of: ":**") else { continue }
            let key = String(trimmed[trimmed.index(trimmed.startIndex, offsetBy: 4)..<colonRange.lowerBound])
            let items = String(trimmed[colonRange.upperBound...])
                .split(separator: ",")
                .map { $0.trimmingCharacters(in: CharacterSet.whitespacesAndNewlines.union(CharacterSet(charactersIn: "."))) }
                .filter { !$0.isEmpty }
            coreExpertise[key] = items
        }

        var experience: [[String: Any]] = []
        var currentRole: (title: String, company: String, location: String, dates: String, bullets: [String])?
        for raw in sectionLines("experience") {
            let line = raw.trimmingCharacters(in: .whitespaces)
            if line.isEmpty || line == "---" { continue }
            if line.hasPrefix("### ") {
                if let r = currentRole {
                    experience.append([
                        "title": r.title,
                        "company": r.company,
                        "location": r.location,
                        "dates": r.dates,
                        "bullets": r.bullets,
                    ])
                }
                currentRole = (stripBold(String(line.dropFirst(4))), "", "", "", [])
            } else if var r = currentRole, r.company.isEmpty, !line.hasPrefix("-") {
                let parts = line.split(separator: "|").map { stripBold(String($0)) }
                r.company = parts.indices.contains(0) ? parts[0] : ""
                r.location = parts.indices.contains(1) ? parts[1] : ""
                r.dates = parts.indices.contains(2) ? parts[2] : ""
                currentRole = r
            } else if var r = currentRole, line.hasPrefix("- ") {
                r.bullets.append(stripBold(String(line.dropFirst(2))))
                currentRole = r
            }
        }
        if let r = currentRole {
            experience.append([
                "title": r.title,
                "company": r.company,
                "location": r.location,
                "dates": r.dates,
                "bullets": r.bullets,
            ])
        }

        var technicalSkills: [String] = []
        for line in sectionLines("technical skills") {
            let trimmed = line.trimmingCharacters(in: .whitespaces)
            guard trimmed.hasPrefix("- ") else { continue }
            let body: String
            if let colonRange = trimmed.range(of: ":**") {
                body = String(trimmed[colonRange.upperBound...])
            } else {
                body = String(trimmed.dropFirst(2))
            }
            for item in body.split(separator: ",") {
                let clean = stripBold(String(item)).trimmingCharacters(in: CharacterSet(charactersIn: ". "))
                if !clean.isEmpty { technicalSkills.append(clean) }
            }
        }

        let education: [[String: String]] = parseBullets(sectionLines("education")).map { line in
            let parts = line.split(separator: "|").map { String($0).trimmingCharacters(in: .whitespaces) }
            return [
                "degree": parts.indices.contains(0) ? parts[0] : "",
                "institution": parts.indices.contains(1) ? parts[1] : "",
                "location": parts.indices.contains(2) ? parts[2] : "",
                "dates": parts.indices.contains(3) ? parts[3] : "",
            ]
        }

        let payload: [String: Any] = [
            "schemaVersion": 1,
            "source": "Imported via ChromeExtn macOS Launcher",
            "isTemplate": false,
            "contact": contact,
            "summary": summary,
            "careerHighlights": parseBullets(sectionLines("career highlights")),
            "coreExpertise": coreExpertise,
            "experience": experience,
            "selectedWork": parseBullets(sectionLines("selected product")),
            "aiCapabilities": parseBullets(sectionLines("ai and generative ai")),
            "technicalSkills": technicalSkills,
            "leadership": parseBullets(sectionLines("leadership")),
            "education": education,
            "certifications": parseBullets(sectionLines("certifications")),
            "internationalExperience": parseBullets(sectionLines("international experience")),
        ]

        return try JSONSerialization.data(withJSONObject: payload, options: [.prettyPrinted, .sortedKeys])
    }
}
