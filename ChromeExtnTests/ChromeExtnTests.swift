//
//  ChromeExtnTests.swift
//  ChromeExtnTests
//
//  Created by Avinash Aradya S on 06/12/26.
//

import XCTest
@testable import ChromeExtn

final class ChromeExtnTests: XCTestCase {
    func testMarkdownConverterExtractsProfileSections() throws {
        let sampleMD = """
        # Verified Candidate Profile

        ## Contact Information
        - **Name:** Alex Rivera
        - **Target Roles / Headline:** Senior Product Manager | AI Platforms
        - **Email:** alex@example.com

        ## Professional Summary
        Product leader with 12+ years of experience in data platforms and APIs.

        ## Career Highlights
        - Scaled data APIs to 15 enterprise customers.

        ## Core Expertise
        - **Product Management:** Product strategy, roadmaps, discovery.

        ## Professional Experience
        ### Senior Product Manager
        **SkyData** | Bengaluru, India | May 2022 to Present
        - Owned product roadmap and Databricks governance.

        ## Technical Skills
        - **Data & Platforms:** Databricks, SQL, Python, REST APIs

        ## Education
        - **Executive MBA** | Manipal University | 2014

        ## Certifications & Professional Development
        - Certified Scrum Product Owner (CSPO)
        """

        let jsonData = try CandidateProfileMarkdownConverter.convertToJSONData(markdown: sampleMD)
        let obj = try XCTUnwrap(JSONSerialization.jsonObject(with: jsonData) as? [String: Any])

        let contact = try XCTUnwrap(obj["contact"] as? [String: String])
        XCTAssertEqual(contact["name"], "Alex Rivera")
        XCTAssertEqual(contact["email"], "alex@example.com")

        let experience = try XCTUnwrap(obj["experience"] as? [[String: Any]])
        XCTAssertEqual(experience.count, 1)
        XCTAssertEqual(experience.first?["company"] as? String, "SkyData")

        let skills = try XCTUnwrap(obj["technicalSkills"] as? [String])
        XCTAssertTrue(skills.contains("Databricks"))
        XCTAssertTrue(skills.contains("Python"))
    }

    @MainActor
    func testExtensionInstallerCopiesBundleAndSkipsDevFolders() throws {
        let tempRoot = FileManager.default.temporaryDirectory
            .appendingPathComponent("ChromeExtnTest-\(UUID().uuidString)", isDirectory: true)
        defer { try? FileManager.default.removeItem(at: tempRoot) }

        let installer = ExtensionInstaller()
        XCTAssertTrue(installer.bundledAvailable, "Extension folder should be bundled in ChromeExtn.app Resources")

        let dest = tempRoot.appendingPathComponent("InstalledExtension", isDirectory: true)
        installer.installExtension(to: dest)

        XCTAssertTrue(FileManager.default.fileExists(atPath: dest.appendingPathComponent("manifest.json").path))
        XCTAssertTrue(FileManager.default.fileExists(atPath: dest.appendingPathComponent("sidepanel.html").path))
        XCTAssertTrue(FileManager.default.fileExists(atPath: dest.appendingPathComponent("lib/ats-engine.js").path))
        XCTAssertFalse(FileManager.default.fileExists(atPath: dest.appendingPathComponent("tests").path))
        XCTAssertFalse(FileManager.default.fileExists(atPath: dest.appendingPathComponent("scripts").path))
    }
}
