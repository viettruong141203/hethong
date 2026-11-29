class GitHubCSV {
  constructor({ token, owner, repo, path = 'Data.csv', branch = 'main' }) {
    this.apiUrl = `https://api.github.com/repos/${owner}/${repo}/contents/${path}`;
    this.branch = branch;
    this.headers = {
      'Authorization': `Bearer ${token}`,
      'Accept': 'application/vnd.github.v3+json',
      'Content-Type': 'application/json'
    };
  }

  // Đọc toàn bộ file Data.csv (trả về mảng 2 chiều & mã SHA)
  async read() {
    const res = await fetch(`${this.apiUrl}?ref=${this.branch}&t=${Date.now()}`, {
      headers: this.headers
    });
    if (res.status === 404) return { rows: [], sha: null, raw: '' };
    if (!res.ok) throw new Error(`Lỗi GitHub API (${res.status})`);

    const data = await res.json();
    const raw = decodeURIComponent(escape(atob(data.content.replace(/\n/g, ''))));
    const rows = raw.trim()
      ? raw.trim().split(/\r?\n/).map(line => this.parseCSVLine(line))
      : [];

    return { rows, sha: data.sha, raw };
  }

  // Thêm 1 dòng mới vào cuối file (tự động thử lại nếu bị xung đột)
  async appendRow(newRowArray, retries = 3) {
    for (let i = 0; i < retries; i++) {
      const { sha, raw } = await this.read();
      const newLine = this.toCSVLine(newRowArray);
      const updated = (raw ? raw.trimEnd() + '\n' : '') + newLine + '\n';

      const ok = await this.commit(updated, sha, `Add: ${newRowArray[0] || 'row'}`);
      if (ok) return true;
    }
    throw new Error('Xung đột ghi dữ liệu (409), vui lòng thử lại.');
  }

  // Cập nhật hoặc Xóa dòng theo cột ID (cột đầu tiên - index 0)
  async updateOrDeleteById(id, newRowArray = null, retries = 3) {
    for (let i = 0; i < retries; i++) {
      const { rows, sha } = await this.read();
      if (rows.length === 0) return false;

      const updatedRows = [];
      let found = false;

      for (let r = 0; r < rows.length; r++) {
        if (r > 0 && rows[r][0] === String(id)) {
          found = true;
          if (newRowArray) updatedRows.push(newRowArray); // Sửa dòng
          // Nếu newRowArray === null thì bỏ qua -> Xóa dòng
        } else {
          updatedRows.push(rows[r]);
        }
      }

      if (!found) throw new Error(`Không tìm thấy ID: ${id}`);
      const content = updatedRows.map(r => this.toCSVLine(r)).join('\n') + '\n';
      const ok = await this.commit(content, sha, `${newRowArray ? 'Update' : 'Delete'}: ${id}`);
      if (ok) return true;
    }
    throw new Error('Xung đột ghi dữ liệu (409), vui lòng thử lại.');
  }

  // Gửi lệnh PUT lên GitHub
  async commit(textContent, sha, message) {
    const base64 = btoa(unescape(encodeURIComponent(textContent)));
    const body = { message, content: base64, branch: this.branch };
    if (sha) body.sha = sha;

    const res = await fetch(this.apiUrl, {
      method: 'PUT',
      headers: this.headers,
      body: JSON.stringify(body)
    });

    if (res.status === 409) return false;
    if (!res.ok) throw new Error(`Lỗi lưu file (${res.status})`);
    return true;
  }

  toCSVLine(arr) {
    return arr.map(v => {
      const s = String(v ?? '').replace(/"/g, '""');
      return /[",\n\r]/.test(s) ? `"${s}"` : s;
    }).join(',');
  }

  parseCSVLine(line) {
    const res = [];
    let cur = '', inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') { cur += '"'; i++; }
        else inQuotes = !inQuotes;
      } else if (ch === ',' && !inQuotes) {
        res.push(cur); cur = '';
      } else {
        cur += ch;
      }
    }
    res.push(cur);
    return res;
  }
}
