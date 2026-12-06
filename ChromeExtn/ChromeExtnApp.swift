//
//  ChromeExtnApp.swift
//  ChromeExtn
//
//  Created by Avinash Aradya S on 06/12/26.
//

import SwiftUI
import SwiftData
import UniformTypeIdentifiers

@main
struct ChromeExtnApp: App {
    var body: some Scene {
        DocumentGroup(editing: .itemDocument, migrationPlan: ChromeExtnMigrationPlan.self) {
            ContentView()
        }
    }
}

extension UTType {
    static var itemDocument: UTType {
        UTType(importedAs: "com.example.item-document")
    }
}

struct ChromeExtnMigrationPlan: SchemaMigrationPlan {
    static var schemas: [VersionedSchema.Type] = [
        ChromeExtnVersionedSchema.self,
    ]

    static var stages: [MigrationStage] = [
        // Stages of migration between VersionedSchema, if required.
    ]
}

struct ChromeExtnVersionedSchema: VersionedSchema {
    static var versionIdentifier = Schema.Version(1, 0, 0)

    static var models: [any PersistentModel.Type] = [
        Item.self,
    ]
}
