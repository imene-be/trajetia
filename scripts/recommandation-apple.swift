import Foundation
import FoundationModels

struct Demande: Decodable {
    let instructions: String
    let faits: String
    let options: [String]
}

let modele = SystemLanguageModel.default
guard modele.isAvailable else {
    FileHandle.standardError.write(Data("Modèle Apple indisponible.\n".utf8))
    exit(1)
}

do {
    let entree = FileHandle.standardInput.readDataToEndOfFile()
    let demande = try JSONDecoder().decode(Demande.self, from: entree)
    let session = LanguageModelSession(instructions: demande.instructions)
    let format = DynamicGenerationSchema(name: "Explication", properties: [
        .init(name: "option", schema: DynamicGenerationSchema(name: "Choix", anyOf: demande.options))
    ])
    let schema = try GenerationSchema(root: format, dependencies: [])
    let options = GenerationOptions(samplingMode: .greedy, maximumResponseTokens: 40)
    let resultat = try await session.respond(to: Prompt(demande.faits), schema: schema, options: options)
    FileHandle.standardOutput.write(Data(resultat.content.jsonString.utf8))
} catch {
    FileHandle.standardError.write(Data("Impossible de produire l’explication Apple.\n".utf8))
    exit(1)
}
