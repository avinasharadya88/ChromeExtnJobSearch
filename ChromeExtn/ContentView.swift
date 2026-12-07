//
//  ContentView.swift
//  ChromeExtn
//
//  Created by Avinash Aradya S on 06/12/26.
//

import SwiftUI

struct ContentView: View {
    @StateObject private var installer = ExtensionInstaller()

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            headerSection

            GroupBox("1. Install Extension Bundle") {
                VStack(alignment: .leading, spacing: 10) {
                    HStack {
                        Label(
                            installer.bundledAvailable ? "Extension bundle ready" : "Extension bundle missing",
                            systemImage: installer.bundledAvailable ? "checkmark.circle.fill" : "exclamationmark.triangle.fill"
                        )
                        .foregroundStyle(installer.bundledAvailable ? .green : .orange)
                        Spacer()
                    }

                    if let installed = installer.installedURL {
                        Text(installed.path)
                            .font(.caption.monospaced())
                            .foregroundStyle(.secondary)
                            .textSelection(.enabled)
                            .lineLimit(2)
                    } else {
                        Text("Not yet exported to disk. Click Install Extension below.")
                            .font(.caption)
                            .foregroundStyle(.secondary)
                    }

                    HStack(spacing: 10) {
                        Button(installer.installedURL == nil ? "Install Extension" : "Reinstall / Update") {
                            installer.installToDefaultLocation()
                        }
                        .buttonStyle(.borderedProminent)
                        .disabled(!installer.bundledAvailable)

                        Button("Choose Folder...") {
                            installer.chooseFolderAndInstall()
                        }
                        .disabled(!installer.bundledAvailable)

                        if installer.installedURL != nil {
                            Button("Reveal in Finder") {
                                installer.revealInFinder()
                            }
                            Button("Copy Path") {
                                installer.copyInstalledPath()
                            }
                        }
                    }
                }
                .padding(6)
            }

            GroupBox("2. Local Candidate Profile (Git-Ignored)") {
                VStack(alignment: .leading, spacing: 10) {
                    HStack {
                        Label(
                            installer.hasLocalProfile
                                ? "Verified local profile present (candidate-profile.local.json)"
                                : "Using sample template (import candidate-profile.md to personalize)",
                            systemImage: installer.hasLocalProfile ? "person.crop.circle.badge.checkmark" : "person.crop.circle"
                        )
                        .foregroundStyle(installer.hasLocalProfile ? .green : .secondary)
                        Spacer()
                    }

                    Button("Import candidate-profile.md or .json...") {
                        installer.importLocalProfile()
                    }
                }
                .padding(6)
            }

            GroupBox("3. Load in Google Chrome (macOS)") {
                VStack(alignment: .leading, spacing: 6) {
                    Text("1. Click Open Chrome below (copies chrome://extensions to clipboard).")
                    Text("2. Paste chrome://extensions in Chrome's address bar and enable Developer mode.")
                    Text("3. Click Load unpacked and select the installed Extension folder.")
                    Text("4. Click the HumanResume ATS toolbar icon to open the Side Panel.")

                    HStack {
                        Button("Open Chrome & Copy chrome://extensions") {
                            installer.openGoogleChromeAndCopyURL()
                        }
                        .buttonStyle(.bordered)
                    }
                    .padding(.top, 4)
                }
                .font(.callout)
                .padding(6)
            }

            HStack {
                Image(systemName: installer.isError ? "exclamationmark.circle" : "info.circle")
                    .foregroundStyle(installer.isError ? .red : .secondary)
                Text(installer.statusMessage)
                    .font(.caption)
                    .foregroundStyle(installer.isError ? .red : .secondary)
            }
        }
        .padding(22)
        .frame(width: 640)
    }

    private var headerSection: some View {
        HStack(spacing: 12) {
            Image(systemName: "doc.text.magnifyingglass")
                .font(.system(size: 30, weight: .semibold))
                .foregroundStyle(.teal)
                .frame(width: 48, height: 48)
                .background(.teal.opacity(0.12), in: RoundedRectangle(cornerRadius: 12))

            VStack(alignment: .leading, spacing: 3) {
                Text(ExtensionMetadata.displayName)
                    .font(.title2.bold())
                Text("Embedded skill: \(ExtensionMetadata.skillSource)")
                    .font(.caption)
                    .foregroundStyle(.secondary)
                Text("ATS Rubric: \(ExtensionMetadata.scoringSummary)")
                    .font(.caption2)
                    .foregroundStyle(.secondary)
            }
        }
    }
}

struct ContentView_Previews: PreviewProvider {
    static var previews: some View {
        ContentView()
    }
}
