import SwiftUI

struct Problem: Error { let text: String }

enum Address {
    private static let site = URL(string: "https://evolve-calendars.onrender.com")!
    static var saved: URL {
        get { UserDefaults.standard.string(forKey: "address").flatMap(URL.init) ?? site }
        set { UserDefaults.standard.set(newValue.absoluteString, forKey: "address") }
    }

    static func origin(_ url: URL) -> URL? {
        guard let scheme = url.scheme?.lowercased(), let host = url.host?.lowercased() else { return nil }
        return URL(string: "\(scheme)://\(host)\(url.port.map { ":\($0)" } ?? "")")
    }

    static func find(_ typed: String) async -> Result<(server: URL, page: URL), Problem> {
        let text = typed.trimmingCharacters(in: .whitespacesAndNewlines)
        let full = text.range(of: "^https?://", options: [.regularExpression, .caseInsensitive]) == nil ? "https://\(text)" : text
        guard let page = URL(string: full), let server = origin(page) else { return .failure(Problem(text: "That address does not look right.")) }
        guard server.scheme == "https" || ["localhost", "127.0.0.1"].contains(server.host) else { return .failure(Problem(text: "Use an address that starts with https.")) }
        struct Health: Decodable { let app: String }
        let request = URLRequest(url: server.appendingPathComponent("api/health"), cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 15)
        guard let (data, _) = try? await URLSession.shared.data(for: request) else { return .failure(Problem(text: "That address could not be reached. Check it and your internet connection.")) }
        guard (try? JSONDecoder().decode(Health.self, from: data))?.app == "evolve-calendars" else { return .failure(Problem(text: "No calendar was found at that address.")) }
        return .success((server, page.query == nil ? server : page))
    }
}

struct AddressView: View {
    let onConnect: (URL, URL) -> Void
    let onCancel: () -> Void
    @State private var typed = Address.saved.host ?? ""
    @State private var problem = ""
    @State private var busy = false
    @FocusState private var focused: Bool

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField("calendar.example.com", text: $typed)
                        .keyboardType(.URL)
                        .textContentType(.URL)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .submitLabel(.go)
                        .focused($focused)
                        .onSubmit(connect)
                        .accessibilityIdentifier("address")
                } header: {
                    Text("Web address of your calendar")
                } footer: {
                    VStack(alignment: .leading, spacing: 8) {
                        Text("If someone shared a calendar with you, paste the invitation link here.")
                        if !problem.isEmpty { Text(problem).foregroundStyle(.red) }
                    }
                }
                Section {
                    Button(action: connect) {
                        HStack {
                            Text("Connect")
                            if busy { Spacer(); ProgressView() }
                        }
                    }
                    .disabled(busy || typed.trimmingCharacters(in: .whitespaces).isEmpty)
                }
            }
            .navigationTitle("Calendar address")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel", action: onCancel) }
            }
        }
        .onAppear { focused = true }
    }

    private func connect() {
        guard !busy else { return }
        busy = true
        problem = ""
        Task {
            switch await Address.find(typed) {
            case .success(let found): onConnect(found.server, found.page)
            case .failure(let failure): problem = failure.text
            }
            busy = false
        }
    }
}
