import SwiftUI

/// SULUBOT for iPhone: the real SULUBOT website, full screen. Nothing in here is made up or stored by the app itself.
@main
struct SulubotApp: App {
    @StateObject private var model = WebModel()

    var body: some Scene {
        WindowGroup {
            MainView().environmentObject(model)
        }
    }
}
