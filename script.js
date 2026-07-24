const harFile = document.getElementById('har-file');
const parseButton = document.getElementById('parse-button');
const result = document.getElementById('result');

parseButton.addEventListener('click', () => {
    const reader = new FileReader();
    reader.onload = () => {
        const harData = JSON.parse(reader.result);
        const domains = new Set();

        for (const entry of harData.log.entries) {
            const url = new URL(entry.request.url);
            domains.add(url.hostname);
        }

        result.innerHTML = `
            <h2>解析结果</h2>
            <ul>
                ${[...domains].map(domain => `<li>${domain}</li>`).join('\n')}
            </ul>
        `;
    };

    reader.readAsText(harFile.files[0]);
});
